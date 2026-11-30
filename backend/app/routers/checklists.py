from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from typing import List, Optional
from datetime import datetime, timedelta, timezone

from app.auth.dependencies import get_current_user, require_manager_or_above, require_admin_only
from app.models.user import User, UserRole
from app.models.checklist import (
    ChecklistTemplate,
    DailyChecklist,
    DailyChecklistItem,
    TemplateItem,
    ChecklistStatus,
    TargetRole,
    ChecklistCategory,
    TaskType,
    VerificationStatus,
)
from app.models.audit_log import AuditModule
from app.services.audit import log_audit
from app.services.attendance_engine import get_today_npt_date_str
from app.schemas.checklist import (
    ChecklistTemplateCreate,
    ChecklistTemplateUpdate,
    ChecklistTemplateResponse,
    DailyChecklistResponse,
    DailyChecklistCreate,
    ChecklistItemToggleRequest,
    ChecklistVerifyRequest,
    TemplateItemSchema,
    DailyChecklistItemSchema,
    ChecklistHistorySummary,
    ChecklistHistoryResponse,
)

router = APIRouter(prefix="/checklists", tags=["Checklists"])


def _to_template_response(t: ChecklistTemplate) -> ChecklistTemplateResponse:
    return ChecklistTemplateResponse(
        id=str(t.id),
        title=t.title,
        description=t.description,
        category=t.category,
        target_role=t.target_role,
        assigned_to_user_id=t.assigned_to_user_id,
        assigned_to_user_name=t.assigned_to_user_name,
        requires_manager_verification=t.requires_manager_verification,
        shift_id=t.shift_id,
        shift_name=t.shift_name,
        items=[
            TemplateItemSchema(
                id=i.id,
                title=i.title,
                description=i.description,
                is_mandatory=i.is_mandatory,
                order=i.order,
                requires_numeric_input=i.requires_numeric_input,
                numeric_unit=i.numeric_unit,
                requires_note=i.requires_note,
            )
            for i in t.items
        ],
        is_active=t.is_active,
        auto_generate_daily=t.auto_generate_daily,
        days_of_week=t.days_of_week,
        created_by=t.created_by,
        created_by_name=t.created_by_name,
        created_at=t.created_at,
        updated_at=t.updated_at,
    )


def _to_daily_response(d: DailyChecklist, reference_date: Optional[str] = None) -> DailyChecklistResponse:
    today_ref = reference_date or get_today_npt_date_str()
    eff_start = d.start_date or d.date
    eff_due = d.due_date or d.date
    is_overdue = d.status != ChecklistStatus.completed and eff_due < today_ref
    effective_status = ChecklistStatus.overdue if is_overdue else d.status

    ver_status = d.verification_status
    if d.verified_by_user_id and ver_status == VerificationStatus.not_required:
        ver_status = VerificationStatus.verified
    elif d.requires_manager_verification and ver_status == VerificationStatus.not_required:
        ver_status = VerificationStatus.pending

    return DailyChecklistResponse(
        id=str(d.id),
        template_id=d.template_id,
        title=d.title,
        description=d.description,
        category=d.category,
        date=d.date,
        task_type=d.task_type,
        start_date=eff_start,
        due_date=eff_due,
        carry_over=d.carry_over,
        is_overdue=is_overdue,
        target_role=d.target_role,
        assigned_to_user_id=d.assigned_to_user_id,
        assigned_to_user_name=d.assigned_to_user_name,
        assigned_by_user_id=d.assigned_by_user_id,
        assigned_by_user_name=d.assigned_by_user_name,
        shift_id=d.shift_id,
        shift_name=d.shift_name,
        items=[
            DailyChecklistItemSchema(
                id=i.id,
                title=i.title,
                description=i.description,
                is_mandatory=i.is_mandatory,
                order=i.order,
                is_completed=i.is_completed,
                completed_by_user_id=i.completed_by_user_id,
                completed_by_name=i.completed_by_name,
                completed_at=i.completed_at,
                numeric_input=i.numeric_input,
                numeric_unit=i.numeric_unit,
                notes=i.notes,
            )
            for i in d.items
        ],
        total_items_count=d.total_items_count,
        completed_items_count=d.completed_items_count,
        completion_rate=d.completion_rate,
        status=effective_status,
        requires_manager_verification=d.requires_manager_verification,
        verification_status=ver_status,
        verified_by_user_id=d.verified_by_user_id,
        verified_by_name=d.verified_by_name,
        verified_at=d.verified_at,
        rejected_by_user_id=d.rejected_by_user_id,
        rejected_by_name=d.rejected_by_name,
        rejected_at=d.rejected_at,
        manager_remarks=d.manager_remarks,
        completed_at=d.completed_at,
        created_at=d.created_at,
        updated_at=d.updated_at,
    )


async def ensure_daily_checklists_for_date(date_str: str, include_manual: bool = False) -> tuple[int, int]:
    """Auto-generate missing daily checklist instances from active ChecklistTemplates for date_str.
    Returns (created_count, skipped_count).
    """
    existing = await DailyChecklist.find(DailyChecklist.date == date_str).to_list()
    existing_template_ids = {d.template_id for d in existing if d.template_id}

    try:
        dt = datetime.strptime(date_str, "%Y-%m-%d")
        weekday = dt.weekday()
    except Exception:
        weekday = 0

    query = ChecklistTemplate.find(ChecklistTemplate.is_active == True)  # noqa: E712
    if not include_manual:
        query = query.find(ChecklistTemplate.auto_generate_daily == True)  # noqa: E712
    templates = await query.to_list()

    to_insert: list[DailyChecklist] = []
    skipped_count = 0

    for t in templates:
        if str(t.id) in existing_template_ids:
            continue
        if weekday in t.days_of_week:
            daily_items = [
                DailyChecklistItem(
                    id=i.id,
                    title=i.title,
                    description=i.description,
                    is_mandatory=i.is_mandatory,
                    order=i.order,
                    numeric_unit=i.numeric_unit,
                )
                for i in t.items
            ]
            to_insert.append(DailyChecklist(
                template_id=str(t.id),
                title=t.title,
                description=t.description,
                category=t.category,
                date=date_str,
                task_type=TaskType.daily_routine,
                start_date=date_str,
                due_date=date_str,
                carry_over=False,
                target_role=t.target_role,
                assigned_to_user_id=t.assigned_to_user_id,
                assigned_to_user_name=t.assigned_to_user_name,
                assigned_by_user_id=t.created_by,
                assigned_by_user_name=t.created_by_name,
                shift_id=t.shift_id,
                shift_name=t.shift_name,
                items=daily_items,
                total_items_count=len(daily_items),
                completed_items_count=0,
                completion_rate=0.0,
                status=ChecklistStatus.pending,
                requires_manager_verification=t.requires_manager_verification,
                verification_status=(
                    VerificationStatus.pending
                    if t.requires_manager_verification
                    else VerificationStatus.not_required
                ),
            ))
        else:
            skipped_count += 1

    if to_insert:
        await DailyChecklist.insert_many(to_insert)

    return len(to_insert), skipped_count


@router.get("/my-today", response_model=List[DailyChecklistResponse])
async def get_my_today_checklists(
    current_user: User = Depends(get_current_user),
):
    """Fetch daily, multi-day, and carried-over checklists relevant to the logged-in user."""
    today_date = get_today_npt_date_str()
    await ensure_daily_checklists_for_date(today_date, include_manual=False)

    user_id = str(current_user.id)
    user_role = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)

    applicable_roles = {TargetRole.all}
    if user_role in ("manager", "admin"):
        applicable_roles.add(TargetRole.manager)
    if user_role == "cashier":
        applicable_roles.add(TargetRole.cashier)

    # User can see:
    # 1. Records dated today
    # 2. Multi-day tasks spanning today (start_date <= today <= due_date)
    # 3. Incomplete carry-over tasks past their due_date
    records = await DailyChecklist.find({
        "$or": [
            {"date": today_date},
            {"start_date": {"$lte": today_date}, "due_date": {"$gte": today_date}},
            {
                "due_date": {"$lt": today_date},
                "carry_over": True,
                "status": {"$ne": ChecklistStatus.completed.value},
            },
        ]
    }).sort("category").to_list()

    relevant = []
    for r in records:
        if r.assigned_to_user_id == user_id:
            relevant.append(r)
        elif r.assigned_to_user_id is None:
            if r.target_role in applicable_roles:
                relevant.append(r)

    return [_to_daily_response(r, reference_date=today_date) for r in relevant]


@router.patch("/{checklist_id}/items/{item_id}", response_model=DailyChecklistResponse)
async def toggle_checklist_item(
    checklist_id: str,
    item_id: str,
    body: ChecklistItemToggleRequest,
    current_user: User = Depends(get_current_user),
):
    """Toggle a checklist item completed or incomplete with optional numeric/notes data."""
    try:
        checklist = await DailyChecklist.get(checklist_id)
    except Exception:
        checklist = None
    if not checklist:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Daily checklist not found")

    user_role = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)
    is_mgr = user_role in ("admin", "manager")
    if not is_mgr:
        if checklist.assigned_to_user_id and checklist.assigned_to_user_id != str(current_user.id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not authorized to update this checklist")
        if checklist.target_role == TargetRole.manager:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Manager role required for this checklist")

    target_item = None
    for item in checklist.items:
        if item.id == item_id:
            target_item = item
            break

    if not target_item:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Item not found in checklist")

    now_utc = datetime.now(timezone.utc)
    target_item.is_completed = body.is_completed

    if body.is_completed:
        target_item.completed_by_user_id = str(current_user.id)
        target_item.completed_by_name = current_user.name
        target_item.completed_at = now_utc
        if body.numeric_input is not None:
            target_item.numeric_input = body.numeric_input
        if body.notes is not None:
            target_item.notes = body.notes
    else:
        target_item.completed_by_user_id = None
        target_item.completed_by_name = None
        target_item.completed_at = None

    # Recalculate totals
    total = len(checklist.items)
    checklist.total_items_count = total
    completed_count = sum(1 for it in checklist.items if it.is_completed)
    checklist.completed_items_count = completed_count
    checklist.completion_rate = round((completed_count / total * 100), 1) if total > 0 else 0.0

    if completed_count == total and total > 0:
        checklist.status = ChecklistStatus.completed
        checklist.completed_at = now_utc
        if checklist.verification_status == VerificationStatus.rejected:
            checklist.verification_status = (
                VerificationStatus.pending
                if checklist.requires_manager_verification
                else VerificationStatus.not_required
            )
    elif completed_count > 0:
        checklist.status = ChecklistStatus.in_progress
        checklist.completed_at = None
    else:
        checklist.status = ChecklistStatus.pending
        checklist.completed_at = None

    checklist.updated_at = now_utc
    await checklist.save()
    return _to_daily_response(checklist)


@router.get("/overview", response_model=List[DailyChecklistResponse])
async def get_checklists_overview(
    date: Optional[str] = Query(None, description="YYYY-MM-DD"),
    assigned_to_user_id: Optional[str] = Query(None, description="Filter by user ID or '__role__' for role-broadcast"),
    target_role: Optional[TargetRole] = Query(None),
    status_filter: Optional[ChecklistStatus] = Query(None, alias="status"),
    category: Optional[ChecklistCategory] = Query(None),
    _: User = Depends(require_manager_or_above),
):
    """Manager overview: View operational checklists for a date with optional filters."""
    today_date = get_today_npt_date_str()
    target_date = date or today_date

    # Only auto-generate templates when viewing today (never retroactively create past checklists)
    if target_date == today_date:
        await ensure_daily_checklists_for_date(target_date, include_manual=False)

    or_conditions: list[dict] = [
        {"date": target_date},
        {"start_date": {"$lte": target_date}, "due_date": {"$gte": target_date}},
    ]
    if target_date == today_date:
        or_conditions.append({
            "due_date": {"$lt": today_date},
            "carry_over": True,
            "status": {"$ne": ChecklistStatus.completed.value},
        })

    checklists = await DailyChecklist.find({"$or": or_conditions}).sort("target_role", "category").to_list()
    responses = [_to_daily_response(c, reference_date=today_date) for c in checklists]

    if assigned_to_user_id:
        if assigned_to_user_id == "__role__":
            responses = [r for r in responses if not r.assigned_to_user_id]
        else:
            responses = [r for r in responses if r.assigned_to_user_id == assigned_to_user_id]
    if target_role:
        responses = [r for r in responses if r.target_role == target_role]
    if status_filter:
        responses = [r for r in responses if r.status == status_filter]
    if category:
        responses = [r for r in responses if r.category == category]

    return responses


@router.get("/history", response_model=ChecklistHistoryResponse)
async def get_checklists_history(
    start_date: Optional[str] = Query(None, description="YYYY-MM-DD (defaults to 7 days ago)"),
    end_date: Optional[str] = Query(None, description="YYYY-MM-DD (defaults to today)"),
    assigned_to_user_id: Optional[str] = Query(None),
    target_role: Optional[TargetRole] = Query(None),
    status_filter: Optional[ChecklistStatus] = Query(None, alias="status"),
    category: Optional[ChecklistCategory] = Query(None),
    verification_status: Optional[VerificationStatus] = Query(None),
    _: User = Depends(require_manager_or_above),
):
    """Historic compliance report across a date range for managers and admins."""
    today_date = get_today_npt_date_str()
    eff_end = end_date or today_date
    if start_date:
        eff_start = start_date
    else:
        try:
            end_dt = datetime.strptime(eff_end, "%Y-%m-%d")
            eff_start = (end_dt - timedelta(days=6)).strftime("%Y-%m-%d")
        except Exception:
            eff_start = eff_end

    records = await DailyChecklist.find(
        DailyChecklist.date >= eff_start,
        DailyChecklist.date <= eff_end,
    ).sort("-date", "target_role", "category").to_list()

    responses = [_to_daily_response(r, reference_date=today_date) for r in records]

    if assigned_to_user_id:
        if assigned_to_user_id == "__role__":
            responses = [r for r in responses if not r.assigned_to_user_id]
        else:
            responses = [r for r in responses if r.assigned_to_user_id == assigned_to_user_id]
    if target_role:
        responses = [r for r in responses if r.target_role == target_role]
    if status_filter:
        responses = [r for r in responses if r.status == status_filter]
    if category:
        responses = [r for r in responses if r.category == category]
    if verification_status:
        responses = [r for r in responses if r.verification_status == verification_status]

    total = len(responses)
    completed = sum(1 for r in responses if r.status == ChecklistStatus.completed)
    overdue = sum(1 for r in responses if r.status == ChecklistStatus.overdue)
    verified = sum(1 for r in responses if r.verification_status == VerificationStatus.verified)
    rejected = sum(1 for r in responses if r.verification_status == VerificationStatus.rejected)
    avg_rate = round(sum(r.completion_rate for r in responses) / total, 1) if total > 0 else 0.0

    return ChecklistHistoryResponse(
        summary=ChecklistHistorySummary(
            total_checklists=total,
            completed_checklists=completed,
            overdue_checklists=overdue,
            verified_checklists=verified,
            rejected_checklists=rejected,
            average_completion_rate=avg_rate,
        ),
        items=responses,
    )


async def _resolve_user_name(user_id: Optional[str]) -> Optional[str]:
    if not user_id:
        return None
    try:
        target_u = await User.get(user_id)
    except Exception:
        target_u = None
    if not target_u:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Assigned user not found")
    return target_u.name


@router.post("", response_model=DailyChecklistResponse, status_code=status.HTTP_201_CREATED)
async def create_daily_checklist(
    body: DailyChecklistCreate,
    request: Request,
    manager: User = Depends(require_manager_or_above),
):
    """Manager creates a direct, quick, or multi-day checklist."""
    today_date = get_today_npt_date_str()
    eff_start = body.start_date or today_date
    eff_due = body.due_date or eff_start
    if eff_due < eff_start:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Due date cannot be earlier than start date")

    is_multi_day = eff_due > eff_start or body.task_type == TaskType.multi_day
    eff_task_type = TaskType.multi_day if is_multi_day else body.task_type
    eff_carry_over = True if is_multi_day else body.carry_over

    daily_items = [
        DailyChecklistItem(
            id=i.id,
            title=i.title,
            description=i.description,
            is_mandatory=i.is_mandatory,
            order=i.order,
            numeric_unit=i.numeric_unit,
        )
        for i in body.items
    ]

    assigned_user_name = await _resolve_user_name(body.assigned_to_user_id)

    daily = DailyChecklist(
        title=body.title,
        description=body.description,
        category=body.category,
        date=eff_start,
        task_type=eff_task_type,
        start_date=eff_start,
        due_date=eff_due,
        carry_over=eff_carry_over,
        target_role=body.target_role,
        assigned_to_user_id=body.assigned_to_user_id,
        assigned_to_user_name=assigned_user_name,
        assigned_by_user_id=str(manager.id),
        assigned_by_user_name=manager.name,
        shift_id=body.shift_id,
        items=daily_items,
        total_items_count=len(daily_items),
        completed_items_count=0,
        completion_rate=0.0,
        status=ChecklistStatus.pending,
        requires_manager_verification=body.requires_manager_verification,
        verification_status=(
            VerificationStatus.pending
            if body.requires_manager_verification
            else VerificationStatus.not_required
        ),
    )
    await daily.insert()

    await log_audit(
        module=AuditModule.checklists,
        action="create_daily_checklist",
        user=manager,
        request=request,
        entity_type="daily_checklist",
        entity_id=str(daily.id),
        new={
            "title": daily.title,
            "target_role": daily.target_role.value,
            "assigned_to": assigned_user_name,
            "start_date": eff_start,
            "due_date": eff_due,
        },
    )
    return _to_daily_response(daily, reference_date=today_date)


@router.post("/{checklist_id}/verify", response_model=DailyChecklistResponse)
async def verify_checklist(
    checklist_id: str,
    body: ChecklistVerifyRequest,
    request: Request,
    manager: User = Depends(require_manager_or_above),
):
    """Manager verification / sign-off or rejection for rework on a checklist."""
    checklist = await DailyChecklist.get(checklist_id)
    if not checklist:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Checklist not found")

    now_utc = datetime.now(timezone.utc)

    if body.action == "reject":
        if not body.remarks or not body.remarks.strip():
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail="Remarks are required when rejecting a checklist for rework",
            )
        checklist.verification_status = VerificationStatus.rejected
        checklist.rejected_by_user_id = str(manager.id)
        checklist.rejected_by_name = manager.name
        checklist.rejected_at = now_utc
        checklist.verified_by_user_id = None
        checklist.verified_by_name = None
        checklist.verified_at = None
        checklist.manager_remarks = body.remarks.strip()
        if checklist.status == ChecklistStatus.completed and checklist.total_items_count > 0:
            checklist.status = ChecklistStatus.in_progress
            checklist.completed_at = None
        audit_action = "reject_checklist"
    else:
        if not body.force_override:
            incomplete_mandatory = [
                i for i in checklist.items if i.is_mandatory and not i.is_completed
            ]
            if incomplete_mandatory:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Cannot sign off before all mandatory tasks are completed",
                )
            if checklist.total_items_count > 0 and checklist.completed_items_count == 0:
                raise HTTPException(
                    status.HTTP_400_BAD_REQUEST,
                    detail="Cannot sign off a checklist with no completed items",
                )

        checklist.verification_status = VerificationStatus.verified
        checklist.verified_by_user_id = str(manager.id)
        checklist.verified_by_name = manager.name
        checklist.verified_at = now_utc
        checklist.rejected_by_user_id = None
        checklist.rejected_by_name = None
        checklist.rejected_at = None
        if body.remarks is not None:
            checklist.manager_remarks = body.remarks.strip() or None
        audit_action = "verify_checklist"

    checklist.updated_at = now_utc
    await checklist.save()

    await log_audit(
        module=AuditModule.checklists,
        action=audit_action,
        user=manager,
        request=request,
        entity_type="daily_checklist",
        entity_id=str(checklist.id),
        new={"action": body.action, "by": manager.name, "remarks": body.remarks},
    )
    return _to_daily_response(checklist)


@router.post("/generate-daily", response_model=List[DailyChecklistResponse])
async def trigger_generate_daily_checklists(
    response: Response,
    date: Optional[str] = Query(None, description="YYYY-MM-DD"),
    include_manual: bool = Query(True, description="Include active templates even if auto_generate_daily is false"),
    _: User = Depends(require_manager_or_above),
):
    """Manually trigger daily checklist generation from active templates."""
    target_date = date or get_today_npt_date_str()
    created_count, skipped_count = await ensure_daily_checklists_for_date(
        target_date, include_manual=include_manual
    )
    response.headers["X-Generated-Count"] = str(created_count)
    response.headers["X-Skipped-Count"] = str(skipped_count)
    checklists = await DailyChecklist.find(DailyChecklist.date == target_date).sort("target_role", "category").to_list()
    return [_to_daily_response(c, reference_date=target_date) for c in checklists]


# ── Templates CRUD ─────────────────────────────────────────────────────────────

@router.get("/templates", response_model=List[ChecklistTemplateResponse])
async def list_templates(
    include_inactive: bool = Query(False),
    _: User = Depends(get_current_user),
):
    """List reusable checklist templates."""
    query = ChecklistTemplate.find()
    if not include_inactive:
        query = query.find(ChecklistTemplate.is_active == True)  # noqa: E712
    templates = await query.sort("target_role", "category").to_list()
    return [_to_template_response(t) for t in templates]


@router.post("/templates", response_model=ChecklistTemplateResponse, status_code=status.HTTP_201_CREATED)
async def create_template(
    body: ChecklistTemplateCreate,
    request: Request,
    manager: User = Depends(require_manager_or_above),
):
    """Create a new reusable checklist template."""
    assigned_user_name = await _resolve_user_name(body.assigned_to_user_id)
    items = [
        TemplateItem(
            id=i.id,
            title=i.title,
            description=i.description,
            is_mandatory=i.is_mandatory,
            order=i.order,
            requires_numeric_input=i.requires_numeric_input,
            numeric_unit=i.numeric_unit,
            requires_note=i.requires_note,
        )
        for i in body.items
    ]
    template = ChecklistTemplate(
        title=body.title,
        description=body.description,
        category=body.category,
        target_role=body.target_role,
        assigned_to_user_id=body.assigned_to_user_id,
        assigned_to_user_name=assigned_user_name,
        requires_manager_verification=body.requires_manager_verification,
        shift_id=body.shift_id,
        shift_name=body.shift_name,
        items=items,
        is_active=body.is_active,
        auto_generate_daily=body.auto_generate_daily,
        days_of_week=body.days_of_week,
        created_by=str(manager.id),
        created_by_name=manager.name,
    )
    await template.insert()

    if template.is_active and template.auto_generate_daily:
        await ensure_daily_checklists_for_date(get_today_npt_date_str(), include_manual=False)

    await log_audit(
        module=AuditModule.checklists,
        action="create_template",
        user=manager,
        request=request,
        entity_type="checklist_template",
        entity_id=str(template.id),
        new={
            "title": template.title,
            "category": template.category.value,
            "target_role": template.target_role.value,
            "assigned_to": assigned_user_name,
        },
    )
    return _to_template_response(template)


@router.patch("/templates/{template_id}", response_model=ChecklistTemplateResponse)
async def update_template(
    template_id: str,
    body: ChecklistTemplateUpdate,
    request: Request,
    manager: User = Depends(require_manager_or_above),
):
    """Update a checklist template."""
    template = await ChecklistTemplate.get(template_id)
    if not template:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Template not found")

    update_dict = body.model_dump(exclude_unset=True)
    if "assigned_to_user_id" in update_dict:
        uid = update_dict["assigned_to_user_id"]
        template.assigned_to_user_id = uid
        template.assigned_to_user_name = await _resolve_user_name(uid)
        del update_dict["assigned_to_user_id"]

    if "items" in update_dict and update_dict["items"] is not None:
        template.items = [
            TemplateItem(
                id=i["id"] if isinstance(i, dict) else i.id,
                title=i["title"] if isinstance(i, dict) else i.title,
                description=i.get("description") if isinstance(i, dict) else getattr(i, "description", None),
                is_mandatory=i.get("is_mandatory", True) if isinstance(i, dict) else getattr(i, "is_mandatory", True),
                order=i.get("order", 1) if isinstance(i, dict) else getattr(i, "order", 1),
                requires_numeric_input=i.get("requires_numeric_input", False) if isinstance(i, dict) else getattr(i, "requires_numeric_input", False),
                numeric_unit=i.get("numeric_unit") if isinstance(i, dict) else getattr(i, "numeric_unit", None),
                requires_note=i.get("requires_note", False) if isinstance(i, dict) else getattr(i, "requires_note", False),
            )
            for i in update_dict["items"]
        ]
        del update_dict["items"]

    for k, v in update_dict.items():
        setattr(template, k, v)

    template.updated_at = datetime.now(timezone.utc)
    await template.save()
    return _to_template_response(template)


@router.delete("/{checklist_id}", status_code=status.HTTP_200_OK)
async def delete_daily_checklist(
    checklist_id: str,
    request: Request,
    manager: User = Depends(require_manager_or_above),
):
    """Delete a daily checklist instance."""
    checklist = await DailyChecklist.get(checklist_id)
    if not checklist:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Checklist not found")

    title = checklist.title
    date_val = checklist.date
    await checklist.delete()

    await log_audit(
        module=AuditModule.checklists,
        action="delete_daily_checklist",
        user=manager,
        request=request,
        entity_type="daily_checklist",
        entity_id=checklist_id,
        previous={"title": title, "date": date_val},
    )
    return {"message": f"Daily checklist '{title}' deleted successfully"}


@router.delete("/templates/{template_id}", status_code=status.HTTP_200_OK)
async def deactivate_template(
    template_id: str,
    request: Request,
    manager: User = Depends(require_manager_or_above),
):
    """Permanently delete a template and cascade-delete any of today's instances spawned from it."""
    template = await ChecklistTemplate.get(template_id)
    if not template:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Template not found")

    title = template.title

    # Cascade delete any today's daily checklist instance spawned from this template
    today_date = get_today_npt_date_str()
    await DailyChecklist.find(
        DailyChecklist.template_id == template_id,
        DailyChecklist.date == today_date,
    ).delete()

    await template.delete()

    await log_audit(
        module=AuditModule.checklists,
        action="delete_template",
        user=manager,
        request=request,
        entity_type="checklist_template",
        entity_id=template_id,
        previous={"title": title},
    )
    return {"message": f"Template '{title}' deleted successfully"}
