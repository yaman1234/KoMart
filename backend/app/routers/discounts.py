from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from app.auth.dependencies import get_current_user, require_manager_or_above, require_admin_only
from app.models.discount_rule import DiscountRule, DiscountRuleType
from app.models.user import User
from app.schemas.discount import (
    DiscountRuleCreate,
    DiscountRuleResponse,
    DiscountRuleUpdate,
    EvaluateDiscountRequest,
    EvaluateDiscountResponse,
)
from app.services.discounts import evaluate_discounts

router = APIRouter(prefix="/discounts", tags=["Discounts"])


def _to_response(rule: DiscountRule) -> DiscountRuleResponse:
    return DiscountRuleResponse(
        id=str(rule.id),
        name=rule.name,
        code=rule.code,
        rule_type=rule.rule_type,
        value=rule.value,
        product_ids=rule.product_ids,
        category=rule.category,
        min_cart_total=rule.min_cart_total,
        min_line_qty=getattr(rule, "min_line_qty", 0) or 0,
        buy_qty=max(1, int(getattr(rule, "buy_qty", 1) or 1)),
        get_qty=max(1, int(getattr(rule, "get_qty", 1) or 1)),
        sell_uom=getattr(rule, "sell_uom", "") or "",
        max_discount=rule.max_discount,
        starts_at=rule.starts_at.isoformat() if rule.starts_at else None,
        ends_at=rule.ends_at.isoformat() if rule.ends_at else None,
        is_active=rule.is_active,
        priority=rule.priority,
        created_at=rule.created_at.isoformat(),
        updated_at=rule.updated_at.isoformat(),
    )


def _validate_rule_payload(
    rule_type: DiscountRuleType,
    *,
    product_ids: list[str],
    category: str,
    value: float,
    buy_qty: int = 1,
    get_qty: int = 1,
) -> None:
    if rule_type in (
        DiscountRuleType.product_percent,
        DiscountRuleType.product_flat,
        DiscountRuleType.product_bogo,
    ):
        if not product_ids:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="At least one product is required for product discounts")
    if rule_type == DiscountRuleType.product_bogo:
        if buy_qty < 1 or get_qty < 1:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Buy qty and get qty must be at least 1")
    if rule_type in (DiscountRuleType.category_percent, DiscountRuleType.category_flat):
        if not category:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="category is required for category discounts")
    if rule_type in (DiscountRuleType.product_percent, DiscountRuleType.category_percent, DiscountRuleType.cart_percent):
        if value > 100:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Percentage discount cannot exceed 100")


@router.get("", response_model=list[DiscountRuleResponse])
async def list_discount_rules(
    active_only: bool = Query(True),
    _: User = Depends(get_current_user),
):
    query = DiscountRule.find()
    if active_only:
        query = query.find(DiscountRule.is_active == True)  # noqa: E712
    rules = await query.sort("-priority", "name").to_list()
    return [_to_response(r) for r in rules]


@router.post("/evaluate", response_model=EvaluateDiscountResponse)
async def evaluate_cart_discounts(
    body: EvaluateDiscountRequest,
    _: User = Depends(get_current_user),
):
    return await evaluate_discounts(
        body.items,
        coupon_code=body.coupon_code,
        excluded_promotions=body.excluded_promotions,
    )


@router.post("", response_model=DiscountRuleResponse, status_code=status.HTTP_201_CREATED)
async def create_discount_rule(
    body: DiscountRuleCreate,
    request: Request,
    current_user: User = Depends(require_manager_or_above),
):
    from app.models.audit_log import AuditModule
    from app.services.audit import log_audit

    _validate_rule_payload(
        body.rule_type,
        product_ids=body.product_ids,
        category=body.category,
        value=body.value,
        buy_qty=body.buy_qty,
        get_qty=body.get_qty,
    )
    if body.starts_at and body.ends_at and body.starts_at > body.ends_at:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="starts_at cannot be after ends_at")
    if body.code:
        existing = await DiscountRule.find_one(DiscountRule.code == body.code.strip().upper())
        if existing:
            raise HTTPException(status.HTTP_409_CONFLICT, detail="Coupon code already exists")
    data = body.model_dump()
    data["code"] = body.code.strip().upper() if body.code else ""
    if body.rule_type == DiscountRuleType.product_bogo:
        data["value"] = 0
        data["category"] = ""
    rule = DiscountRule(**data)
    await rule.insert()
    await log_audit(
        module=AuditModule.discounts,
        action="create",
        user=current_user,
        request=request,
        entity_type="discount_rule",
        entity_id=str(rule.id),
        new={"name": rule.name, "rule_type": rule.rule_type.value, "value": rule.value, "code": rule.code},
    )
    return _to_response(rule)


@router.patch("/{rule_id}", response_model=DiscountRuleResponse)
async def update_discount_rule(
    rule_id: str,
    body: DiscountRuleUpdate,
    request: Request,
    current_user: User = Depends(require_manager_or_above),
):
    from app.models.audit_log import AuditModule
    from app.services.audit import log_audit

    rule = await DiscountRule.get(rule_id)
    if not rule:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Discount rule not found")
    before = {"name": rule.name, "rule_type": rule.rule_type.value, "value": rule.value, "is_active": rule.is_active}
    data = {k: v for k, v in body.model_dump().items() if v is not None}
    if "code" in data:
        code = (data["code"] or "").strip().upper()
        if code:
            dup = await DiscountRule.find_one(DiscountRule.code == code)
            if dup and str(dup.id) != rule_id:
                raise HTTPException(status.HTTP_409_CONFLICT, detail="Coupon code already exists")
        data["code"] = code
    merged_type = data.get("rule_type", rule.rule_type)
    merged_products = data.get("product_ids", rule.product_ids)
    merged_category = data.get("category", rule.category)
    merged_value = data.get("value", rule.value)
    merged_buy = data.get("buy_qty", getattr(rule, "buy_qty", 1) or 1)
    merged_get = data.get("get_qty", getattr(rule, "get_qty", 1) or 1)
    merged_start = data.get("starts_at", rule.starts_at)
    merged_end = data.get("ends_at", rule.ends_at)
    if merged_start and merged_end and merged_start > merged_end:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="starts_at cannot be after ends_at")
    _validate_rule_payload(
        merged_type,
        product_ids=merged_products,
        category=merged_category,
        value=merged_value,
        buy_qty=merged_buy,
        get_qty=merged_get,
    )
    if merged_type == DiscountRuleType.product_bogo:
        data["value"] = 0
        data["category"] = ""
    data["updated_at"] = datetime.now(timezone.utc)
    await rule.set(data)
    refreshed = await DiscountRule.get(rule_id)
    await log_audit(
        module=AuditModule.discounts,
        action="update",
        user=current_user,
        request=request,
        entity_type="discount_rule",
        entity_id=rule_id,
        previous=before,
        new={"name": refreshed.name, "rule_type": refreshed.rule_type.value, "value": refreshed.value, "is_active": refreshed.is_active} if refreshed else None,
    )
    return _to_response(refreshed)  # type: ignore[arg-type]


@router.delete("/{rule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_discount_rule(
    rule_id: str,
    request: Request,
    current_user: User = Depends(require_admin_only),
):
    from app.models.audit_log import AuditModule
    from app.services.audit import log_audit

    rule = await DiscountRule.get(rule_id)
    if not rule:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Discount rule not found")
    before = {"name": rule.name, "rule_type": rule.rule_type.value, "value": rule.value}
    await rule.delete()
    await log_audit(
        module=AuditModule.discounts,
        action="delete",
        user=current_user,
        request=request,
        entity_type="discount_rule",
        entity_id=rule_id,
        previous=before,
    )
