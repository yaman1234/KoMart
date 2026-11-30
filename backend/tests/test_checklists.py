"""Tests for Daily Operational Checklists & Templates API."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.database import init_db
from app.models.user import User, UserRole
from app.models.checklist import (
    ChecklistTemplate,
    DailyChecklist,
    DailyChecklistItem,
    ChecklistStatus,
    TargetRole,
    ChecklistCategory,
)
from app.auth.jwt import hash_password
from app.services.attendance_engine import get_today_npt_date_str


@pytest.fixture(autouse=True)
async def setup_db():
    await init_db()


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture
async def manager_user():
    email = "checklist-mgr@komart.com"
    existing = await User.find_one(User.email == email)
    if existing:
        await existing.delete()
    user = User(
        email=email,
        name="Checklist Manager",
        hashed_password=hash_password("mgrpass123"),
        role=UserRole.manager,
        is_active=True,
    )
    await user.insert()
    yield user
    await user.delete()


@pytest.fixture
async def cashier_user():
    email = "checklist-cashier@komart.com"
    existing = await User.find_one(User.email == email)
    if existing:
        await existing.delete()
    user = User(
        email=email,
        name="Checklist Cashier",
        hashed_password=hash_password("cashierpass123"),
        role=UserRole.cashier,
        is_active=True,
    )
    await user.insert()
    yield user
    await user.delete()


@pytest.fixture
async def admin_user():
    email = "checklist-admin@komart.com"
    existing = await User.find_one(User.email == email)
    if existing:
        await existing.delete()
    user = User(
        email=email,
        name="Checklist Admin",
        hashed_password=hash_password("adminpass123"),
        role=UserRole.admin,
        is_active=True,
    )
    await user.insert()
    yield user
    await user.delete()


async def get_token(client: AsyncClient, email: str, password: str) -> str:
    res = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


@pytest.mark.asyncio
async def test_list_and_create_template(client, manager_user):
    token = await get_token(client, manager_user.email, "mgrpass123")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. List templates
    res = await client.get("/api/v1/checklists/templates", headers=headers)
    assert res.status_code == 200
    templates = res.json()
    assert isinstance(templates, list)

    # 2. Create template
    payload = {
        "title": "Chilled Display Inspection",
        "description": "Daily morning beverage and fresh food temperature check",
        "category": "opening",
        "target_role": "all",
        "items": [
            {
                "id": "c1",
                "title": "Check display fridge temperature",
                "is_mandatory": True,
                "order": 1,
                "requires_numeric_input": True,
                "numeric_unit": "°C",
            },
            {
                "id": "c2",
                "title": "Restock drinks from walk-in cold room",
                "is_mandatory": False,
                "order": 2,
            },
        ],
        "is_active": True,
        "auto_generate_daily": True,
        "days_of_week": [0, 1, 2, 3, 4, 5, 6],
    }
    res = await client.post("/api/v1/checklists/templates", headers=headers, json=payload)
    assert res.status_code == 201
    created = res.json()
    assert created["title"] == "Chilled Display Inspection"
    assert len(created["items"]) == 2
    assert created["items"][0]["requires_numeric_input"] is True

    # Cleanup template
    await ChecklistTemplate.find_one(ChecklistTemplate.title == "Chilled Display Inspection").delete()


@pytest.mark.asyncio
async def test_my_today_checklists_and_toggle(client, cashier_user):
    token = await get_token(client, cashier_user.email, "cashierpass123")
    headers = {"Authorization": f"Bearer {token}"}

    today_date = get_today_npt_date_str()
    d = DailyChecklist(
        title="Test Cashier Checklist",
        category=ChecklistCategory.opening,
        date=today_date,
        target_role=TargetRole.cashier,
        assigned_by_user_id="test",
        assigned_by_user_name="Test Manager",
        items=[
            DailyChecklistItem(
                id="item-test-1",
                title="Test Item 1",
                is_mandatory=True,
                order=1,
            )
        ],
        total_items_count=1,
    )
    await d.insert()

    # 1. Get my today checklists
    res = await client.get("/api/v1/checklists/my-today", headers=headers)
    assert res.status_code == 200
    today_checklists = res.json()
    assert len(today_checklists) > 0

    first_checklist = next(c for c in today_checklists if c["id"] == str(d.id))
    checklist_id = first_checklist["id"]
    item_to_toggle = first_checklist["items"][0]
    item_id = item_to_toggle["id"]

    # 2. Toggle item to completed
    res = await client.patch(
        f"/api/v1/checklists/{checklist_id}/items/{item_id}",
        headers=headers,
        json={"is_completed": True, "notes": "Completed smoothly", "numeric_input": 4.5},
    )
    assert res.status_code == 200
    updated = res.json()
    assert updated["completed_items_count"] >= 1
    assert updated["completion_rate"] > 0
    toggled_item = next(it for it in updated["items"] if it["id"] == item_id)
    assert toggled_item["is_completed"] is True
    assert toggled_item["completed_by_name"] == "Checklist Cashier"
    assert toggled_item["numeric_input"] == 4.5
    assert toggled_item["notes"] == "Completed smoothly"

    # 3. Toggle back to incomplete
    res = await client.patch(
        f"/api/v1/checklists/{checklist_id}/items/{item_id}",
        headers=headers,
        json={"is_completed": False},
    )
    assert res.status_code == 200
    untoggled = res.json()
    toggled_item2 = next(it for it in untoggled["items"] if it["id"] == item_id)
    assert toggled_item2["is_completed"] is False

    await d.delete()


@pytest.mark.asyncio
async def test_manager_overview_and_verify(client, manager_user):
    token = await get_token(client, manager_user.email, "mgrpass123")
    headers = {"Authorization": f"Bearer {token}"}

    today_date = get_today_npt_date_str()
    d = DailyChecklist(
        title="Test Manager Checklist",
        category=ChecklistCategory.opening,
        date=today_date,
        target_role=TargetRole.manager,
        assigned_by_user_id="test",
        assigned_by_user_name="Test Manager",
        items=[
            DailyChecklistItem(
                id="item-m-1",
                title="Verify Vault",
                is_mandatory=True,
                order=1,
            )
        ],
        total_items_count=1,
    )
    await d.insert()

    # 1. Get overview
    res = await client.get("/api/v1/checklists/overview", headers=headers)
    assert res.status_code == 200
    overview_list = res.json()
    assert len(overview_list) > 0

    target = next(c for c in overview_list if c["id"] == str(d.id))
    target_id = target["id"]

    # 2. Cannot verify before mandatory items are completed
    res = await client.post(
        f"/api/v1/checklists/{target_id}/verify",
        headers=headers,
        json={"remarks": "Too early"},
    )
    assert res.status_code == 400

    # 3. Complete mandatory item first
    res = await client.patch(
        f"/api/v1/checklists/{target_id}/items/item-m-1",
        headers=headers,
        json={"is_completed": True},
    )
    assert res.status_code == 200

    # 4. Verify / sign-off on completed checklist
    res = await client.post(
        f"/api/v1/checklists/{target_id}/verify",
        headers=headers,
        json={"action": "approve", "remarks": "Verified opening routine by Shift Manager"},
    )
    assert res.status_code == 200
    verified = res.json()
    assert verified["verified_by_name"] == "Checklist Manager"
    assert verified["verification_status"] == "verified"
    assert verified["manager_remarks"] == "Verified opening routine by Shift Manager"

    # 5. Reject for rework requires remarks
    res = await client.post(
        f"/api/v1/checklists/{target_id}/verify",
        headers=headers,
        json={"action": "reject", "remarks": ""},
    )
    assert res.status_code == 400

    res = await client.post(
        f"/api/v1/checklists/{target_id}/verify",
        headers=headers,
        json={"action": "reject", "remarks": "Please recount vault"},
    )
    assert res.status_code == 200
    rejected = res.json()
    assert rejected["verification_status"] == "rejected"
    assert rejected["rejected_by_name"] == "Checklist Manager"
    assert rejected["status"] == "in_progress"

    await d.delete()


@pytest.mark.asyncio
async def test_update_and_deactivate_template(client, manager_user, admin_user):
    mgr_token = await get_token(client, manager_user.email, "mgrpass123")
    admin_token = await get_token(client, admin_user.email, "adminpass123")

    mgr_headers = {"Authorization": f"Bearer {mgr_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # Create temporary template
    t = ChecklistTemplate(
        title="Temp Deactivate Test",
        category=ChecklistCategory.general,
        target_role=TargetRole.all,
        items=[],
        is_active=True,
        created_by=str(manager_user.id),
        created_by_name=manager_user.name,
    )
    await t.insert()
    temp_id = str(t.id)

    # 1. Update template
    res = await client.patch(
        f"/api/v1/checklists/templates/{temp_id}",
        headers=mgr_headers,
        json={"title": "Updated Temp Title", "description": "New description"},
    )
    assert res.status_code == 200
    assert res.json()["title"] == "Updated Temp Title"

    # 2. Manager deletes template
    res = await client.delete(f"/api/v1/checklists/templates/{temp_id}", headers=mgr_headers)
    assert res.status_code == 200


@pytest.mark.asyncio
async def test_delete_daily_checklist(client, manager_user):
    token = await get_token(client, manager_user.email, "mgrpass123")
    headers = {"Authorization": f"Bearer {token}"}

    # Create daily checklist
    today_date = get_today_npt_date_str()
    d = DailyChecklist(
        title="Checklist to Delete",
        category=ChecklistCategory.general,
        date=today_date,
        target_role=TargetRole.cashier,
        assigned_by_user_id=str(manager_user.id),
        assigned_by_user_name=manager_user.name,
        items=[],
    )
    await d.insert()
    d_id = str(d.id)

    # Delete daily checklist
    res = await client.delete(f"/api/v1/checklists/{d_id}", headers=headers)
    assert res.status_code == 200
    assert "deleted successfully" in res.json()["message"]

    # Verify 404 on subsequent get/delete
    check_exists = await DailyChecklist.get(d_id)
    assert check_exists is None


@pytest.mark.asyncio
async def test_generate_daily_checklists(client, manager_user):
    token = await get_token(client, manager_user.email, "mgrpass123")
    headers = {"Authorization": f"Bearer {token}"}

    # Create active template
    t = ChecklistTemplate(
        title="Active Template for Auto Gen",
        category=ChecklistCategory.opening,
        target_role=TargetRole.cashier,
        items=[],
        is_active=True,
        auto_generate_daily=True,
        days_of_week=[0, 1, 2, 3, 4, 5, 6],
        created_by=str(manager_user.id),
        created_by_name=manager_user.name,
    )
    await t.insert()

    # Clear any daily checklists for date so generation runs
    today_date = get_today_npt_date_str()
    await DailyChecklist.find(DailyChecklist.date == today_date).delete()

    res = await client.post("/api/v1/checklists/generate-daily", headers=headers)
    assert res.status_code == 200
    checklists = res.json()
    assert isinstance(checklists, list)
    assert len(checklists) > 0

    await t.delete()
    await DailyChecklist.find(DailyChecklist.date == today_date).delete()


@pytest.mark.asyncio
async def test_past_date_overview_does_not_autogenerate(client, manager_user):
    token = await get_token(client, manager_user.email, "mgrpass123")
    headers = {"Authorization": f"Bearer {token}"}

    t = ChecklistTemplate(
        title="Active Template Past Guard",
        category=ChecklistCategory.opening,
        target_role=TargetRole.cashier,
        items=[],
        is_active=True,
        auto_generate_daily=True,
        days_of_week=[0, 1, 2, 3, 4, 5, 6],
        created_by=str(manager_user.id),
        created_by_name=manager_user.name,
    )
    await t.insert()

    past_date = "2020-01-01"
    await DailyChecklist.find(DailyChecklist.date == past_date).delete()

    res = await client.get(f"/api/v1/checklists/overview?date={past_date}", headers=headers)
    assert res.status_code == 200
    assert res.json() == []

    await t.delete()


@pytest.mark.asyncio
async def test_second_template_and_manual_generation(client, manager_user):
    token = await get_token(client, manager_user.email, "mgrpass123")
    headers = {"Authorization": f"Bearer {token}"}
    today_date = get_today_npt_date_str()
    await DailyChecklist.find(DailyChecklist.date == today_date).delete()

    t1 = ChecklistTemplate(
        title="Opening Routine Gen Test",
        category=ChecklistCategory.opening,
        target_role=TargetRole.cashier,
        items=[],
        is_active=True,
        auto_generate_daily=True,
        days_of_week=[0, 1, 2, 3, 4, 5, 6],
        created_by=str(manager_user.id),
        created_by_name=manager_user.name,
    )
    await t1.insert()

    res1 = await client.post("/api/v1/checklists/generate-daily", headers=headers)
    assert res1.status_code == 200
    assert any(c["template_id"] == str(t1.id) for c in res1.json())

    # Second template with auto_generate_daily=False should still be generated on manual trigger
    t2 = ChecklistTemplate(
        title="Closing Routine Gen Test",
        category=ChecklistCategory.closing,
        target_role=TargetRole.cashier,
        items=[],
        is_active=True,
        auto_generate_daily=False,
        days_of_week=[0, 1, 2, 3, 4, 5, 6],
        created_by=str(manager_user.id),
        created_by_name=manager_user.name,
    )
    await t2.insert()

    res2 = await client.post("/api/v1/checklists/generate-daily", headers=headers)
    assert res2.status_code == 200
    assert any(c["template_id"] == str(t2.id) for c in res2.json())

    await t1.delete()
    await t2.delete()
    await DailyChecklist.find(DailyChecklist.date == today_date).delete()


@pytest.mark.asyncio
async def test_user_assignment_multiday_and_history(client, manager_user, cashier_user):
    mgr_token = await get_token(client, manager_user.email, "mgrpass123")
    mgr_headers = {"Authorization": f"Bearer {mgr_token}"}
    cashier_token = await get_token(client, cashier_user.email, "cashierpass123")
    cashier_headers = {"Authorization": f"Bearer {cashier_token}"}

    today_date = get_today_npt_date_str()
    await DailyChecklist.find(DailyChecklist.assigned_to_user_id == str(cashier_user.id)).delete()

    # Create a multi-day task assigned specifically to cashier_user
    res = await client.post(
        "/api/v1/checklists",
        headers=mgr_headers,
        json={
            "title": "Deep Clean Freezer",
            "category": "hygiene_safety",
            "target_role": "cashier",
            "assigned_to_user_id": str(cashier_user.id),
            "start_date": "2025-01-01",
            "due_date": "2099-12-31",
            "carry_over": True,
            "requires_manager_verification": True,
            "items": [{"id": "dc-1", "title": "Defrost & sanitize", "is_mandatory": True, "order": 1}],
        },
    )
    assert res.status_code == 201
    created = res.json()
    assert created["assigned_to_user_name"] == "Checklist Cashier"
    assert created["task_type"] == "multi_day"
    assert created["requires_manager_verification"] is True

    # Cashier sees it in my-today
    my_res = await client.get("/api/v1/checklists/my-today", headers=cashier_headers)
    assert my_res.status_code == 200
    assert any(c["id"] == created["id"] for c in my_res.json())

    # Manager filters overview by assigned_to_user_id
    ov_res = await client.get(
        f"/api/v1/checklists/overview?assigned_to_user_id={cashier_user.id}",
        headers=mgr_headers,
    )
    assert ov_res.status_code == 200
    assert any(c["id"] == created["id"] for c in ov_res.json())

    # History endpoint returns summary + items
    hist_res = await client.get(
        f"/api/v1/checklists/history?start_date=2025-01-01&end_date={today_date}&assigned_to_user_id={cashier_user.id}",
        headers=mgr_headers,
    )
    assert hist_res.status_code == 200
    hist_data = hist_res.json()
    assert hist_data["summary"]["total_checklists"] >= 1
    assert any(c["id"] == created["id"] for c in hist_data["items"])

    await DailyChecklist.find(DailyChecklist.assigned_to_user_id == str(cashier_user.id)).delete()

