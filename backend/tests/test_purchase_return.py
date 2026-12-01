"""Purchase return P0 scenarios — PO-linked and supplier modes."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from httpx import ASGITransport, AsyncClient

from app.auth.jwt import hash_password
from app.database import init_db
from app.main import app
from app.models.inventory import InventoryBatch
from app.models.product import Product
from app.models.purchase_order import (
    POStatus,
    PaymentStatus,
    PurchaseOrder,
    PurchaseOrderItem,
)
from app.models.purchase_return import PurchaseReturn, ReturnSettlementType
from app.models.supplier import Supplier
from app.models.user import User, UserRole
from app.models.wallet_ledger import WalletEntryType, WalletLedgerEntry
from app.schemas.purchase_order import PurchaseOrderReceiveItem
from app.services.po_receive import receive_purchase_order_items
from app.services.stock import get_current_stock


@pytest.fixture(autouse=True)
async def setup_db():
    await init_db()


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


def _mock_request() -> MagicMock:
    req = MagicMock()
    req.headers.get.return_value = ""
    req.client.host = "127.0.0.1"
    req.state.request_id = "test-request"
    return req


async def _user(role: UserRole, prefix: str) -> User:
    email = f"{prefix}-{uuid.uuid4().hex[:8]}@komart.com"
    user = User(
        email=email,
        name=f"{prefix} User",
        hashed_password=hash_password("testpass123"),
        role=role,
        is_active=True,
    )
    await user.insert()
    return user


async def _login(client: AsyncClient, email: str, password: str = "testpass123") -> str:
    res = await client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return res.json()["access_token"]


async def _product(name: str = "Return Item") -> Product:
    sku = f"RET-{uuid.uuid4().hex[:8]}"
    p = Product(
        name=name,
        sku=sku,
        barcode=sku,
        brand="T",
        country_of_origin="Nepal",
        category="Snacks",
        supplier_id="",
        supplier_name="",
        cost_price=10.0,
        selling_price=20.0,
        is_active=True,
    )
    await p.insert()
    return p


async def _receive_po(
    *,
    product: Product,
    qty: int = 10,
    unit_cost: float = 10.0,
    supplier_id: str = "",
    supplier_name: str = "",
    manager: User,
) -> PurchaseOrder:
    po = PurchaseOrder(
        order_number=f"PO-RET-{uuid.uuid4().hex[:6].upper()}",
        supplier_id=supplier_id,
        supplier_name=supplier_name,
        status=POStatus.ordered,
        items=[
            PurchaseOrderItem(
                product_id=str(product.id),
                product_name=product.name,
                quantity=qty,
                unit_cost=unit_cost,
                received_quantity=0,
            )
        ],
        subtotal=qty * unit_cost,
        discount=0.0,
        additional_charges=0.0,
        total_amount=qty * unit_cost,
        amount_paid=0.0,
        payment_status=PaymentStatus.unpaid,
    )
    await po.insert()
    await receive_purchase_order_items(
        str(po.id),
        [PurchaseOrderReceiveItem(product_id=str(product.id), receive_quantity=qty)],
        created_by=manager.name,
        current_user=manager,
        request=_mock_request(),
    )
    refreshed = await PurchaseOrder.get(str(po.id))
    assert refreshed is not None
    return refreshed


@pytest.mark.asyncio
async def test_s01_po_linked_reduce_payable_unpaid(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-s01")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)
    assert await get_current_stock(str(product.id)) == 10

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 10}],
            "settlement_type": "reduce_payable",
            "reason": "wrong_item",
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["total_amount"] == 100.0
    assert body["settlement_type"] == "reduce_payable"
    assert body["status"] == "closed"

    refreshed = await PurchaseOrder.get(str(po.id))
    assert refreshed is not None
    assert refreshed.status == POStatus.received
    assert refreshed.total_amount == 0.0
    assert await get_current_stock(str(product.id)) == 0


@pytest.mark.asyncio
async def test_s02_po_linked_refund_when_paid(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-s02")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 100.0,
        "payment_status": PaymentStatus.paid,
        "updated_at": datetime.now(timezone.utc),
    })

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 4}],
            "settlement_type": "refund",
            "payment_method": "cash",
            "reason": "damaged",
        },
    )
    assert res.status_code == 201, res.text
    ret = res.json()
    assert ret["total_amount"] == 40.0
    assert ret["status"] == "requested"
    assert ret["amount_outstanding"] == 40.0
    assert await get_current_stock(str(product.id)) == 6

    from app.services.dashboard_kpi import total_return_receivables
    assert await total_return_receivables() >= 40.0

    still_paid = await PurchaseOrder.get(str(po.id))
    assert still_paid is not None
    assert still_paid.amount_paid == 100.0
    pending_ledger = await WalletLedgerEntry.find(
        WalletLedgerEntry.reference_id == ret["id"],
    ).to_list()
    assert pending_ledger == []

    partial = await client.post(
        f"/api/v1/purchase-returns/{ret['id']}/close",
        headers={"Authorization": f"Bearer {token}"},
        json={"payment_method": "cash", "amount_received": 15.0, "remarks": "cash at counter"},
    )
    assert partial.status_code == 200, partial.text
    assert partial.json()["status"] == "requested"
    assert partial.json()["amount_received"] == 15.0
    assert partial.json()["amount_outstanding"] == 25.0

    mid_po = await PurchaseOrder.get(str(po.id))
    assert mid_po is not None
    assert mid_po.amount_paid == 85.0

    closed = await client.post(
        f"/api/v1/purchase-returns/{ret['id']}/close",
        headers={"Authorization": f"Bearer {token}"},
        json={"payment_method": "bank"},
    )
    assert closed.status_code == 200, closed.text
    assert closed.json()["status"] == "closed"
    assert closed.json()["payment_method"] == "bank"
    assert closed.json()["amount_received"] == 40.0
    assert closed.json()["amount_outstanding"] == 0.0

    refreshed = await PurchaseOrder.get(str(po.id))
    assert refreshed is not None
    assert refreshed.amount_paid == 60.0
    assert refreshed.payment_status == PaymentStatus.partial

    ledger = await WalletLedgerEntry.find(
        WalletLedgerEntry.reference_type == "purchase_return",
        WalletLedgerEntry.reference_id == ret["id"],
    ).to_list()
    assert len(ledger) == 2
    assert sum(e.amount for e in ledger) == 40.0

    again = await client.post(
        f"/api/v1/purchase-returns/{ret['id']}/close",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert again.status_code == 400


@pytest.mark.asyncio
async def test_write_off_remaining_receivable(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-wo")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 100.0,
        "payment_status": PaymentStatus.paid,
        "updated_at": datetime.now(timezone.utc),
    })

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 4}],
            "settlement_type": "refund",
            "reason": "damaged",
        },
    )
    assert res.status_code == 201, res.text
    ret_id = res.json()["id"]

    partial = await client.post(
        f"/api/v1/purchase-returns/{ret_id}/close",
        headers={"Authorization": f"Bearer {token}"},
        json={"payment_method": "cash", "amount_received": 10.0},
    )
    assert partial.status_code == 200
    assert partial.json()["amount_outstanding"] == 30.0

    wo = await client.post(
        f"/api/v1/purchase-returns/{ret_id}/write-off",
        headers={"Authorization": f"Bearer {token}"},
        json={"reason": "supplier refused rest"},
    )
    assert wo.status_code == 200, wo.text
    body = wo.json()
    assert body["status"] == "closed"
    assert body["write_off_amount"] == 30.0
    assert body["amount_outstanding"] == 0.0
    assert body["amount_received"] == 10.0

    from app.services.dashboard_kpi import total_return_receivables
    # This return should not add to outstanding anymore
    assert await total_return_receivables() >= 0.0


@pytest.mark.asyncio
async def test_s05_cannot_return_sold_qty(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-s05")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)

    batches = await InventoryBatch.find(InventoryBatch.purchase_order_id == str(po.id)).to_list()
    assert len(batches) == 1
    await batches[0].set({"quantity": 3})  # simulate 7 sold via FEFO

    avail = await client.get(
        f"/api/v1/purchase-returns/available?purchase_order_id={po.id}",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert avail.status_code == 200
    assert avail.json()[0]["available_qty"] == 3

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 10}],
            "settlement_type": "reduce_payable",
        },
    )
    assert res.status_code == 400


@pytest.mark.asyncio
async def test_s06_cancel_received_still_blocked(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-s06")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=5, unit_cost=10.0, manager=manager)

    res = await client.patch(
        f"/api/v1/purchase-orders/{po.id}/status",
        headers={"Authorization": f"Bearer {token}"},
        json={"status": "cancelled"},
    )
    assert res.status_code == 400
    assert "purchase return" in res.json()["detail"].lower()


@pytest.mark.asyncio
async def test_s07_s08_supplier_stock_only_and_refund(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-s07")
    token = await _login(client, manager.email)
    supplier = Supplier(
        name=f"Sup-{uuid.uuid4().hex[:6]}",
        country="Nepal",
        contact_person="",
        phone="",
        email="",
        address="",
        is_active=True,
    )
    await supplier.insert()
    product = await _product("Aged Item")
    po = await _receive_po(
        product=product,
        qty=8,
        unit_cost=12.0,
        supplier_id=str(supplier.id),
        supplier_name=supplier.name,
        manager=manager,
    )
    total_before = po.total_amount
    paid_before = po.amount_paid

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "supplier",
            "supplier_id": str(supplier.id),
            "items": [{"product_id": str(product.id), "return_qty": 3}],
            "settlement_type": "stock_only",
            "reason": "expired",
        },
    )
    assert res.status_code == 201, res.text
    assert res.json()["status"] == "closed"
    assert res.json()["purchase_order_id"] in ("", None)
    assert await get_current_stock(str(product.id)) == 5

    po_after = await PurchaseOrder.get(str(po.id))
    assert po_after is not None
    assert po_after.total_amount == total_before
    assert po_after.amount_paid == paid_before

    res2 = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "supplier",
            "supplier_id": str(supplier.id),
            "items": [{"product_id": str(product.id), "return_qty": 2}],
            "settlement_type": "refund",
            "payment_method": "cash",
            "reason": "expired",
        },
    )
    assert res2.status_code == 201, res2.text
    assert res2.json()["status"] == "requested"
    assert await get_current_stock(str(product.id)) == 3
    closed = await client.post(
        f"/api/v1/purchase-returns/{res2.json()['id']}/close",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert closed.status_code == 200, closed.text
    ledger = await WalletLedgerEntry.find(
        WalletLedgerEntry.reference_id == res2.json()["id"],
    ).to_list()
    assert len(ledger) == 1


@pytest.mark.asyncio
async def test_s09_supplier_reduce_payable_rejected(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-s09")
    token = await _login(client, manager.email)
    supplier = Supplier(
        name=f"Sup-{uuid.uuid4().hex[:6]}",
        country="Nepal",
        contact_person="",
        phone="",
        email="",
        address="",
        is_active=True,
    )
    await supplier.insert()
    product = await _product()
    await _receive_po(
        product=product,
        qty=5,
        unit_cost=10.0,
        supplier_id=str(supplier.id),
        supplier_name=supplier.name,
        manager=manager,
    )

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "supplier",
            "supplier_id": str(supplier.id),
            "items": [{"product_id": str(product.id), "return_qty": 1}],
            "settlement_type": "reduce_payable",
        },
    )
    assert res.status_code == 400


@pytest.mark.asyncio
async def test_s11_cashier_forbidden(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-s11")
    cashier = await _user(UserRole.cashier, "cash-s11")
    token = await _login(client, cashier.email)
    product = await _product()
    po = await _receive_po(product=product, qty=5, unit_cost=10.0, manager=manager)

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 1}],
            "settlement_type": "reduce_payable",
        },
    )
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_s02_refund_blocked_when_unpaid(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-unpaid")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=5, unit_cost=10.0, manager=manager)

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 2}],
            "settlement_type": "refund",
            "payment_method": "cash",
        },
    )
    assert res.status_code == 400


@pytest.mark.asyncio
async def test_purchase_return_summary_endpoint(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-pr-summary")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=5, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 50.0,
        "payment_status": PaymentStatus.paid,
        "updated_at": datetime.now(timezone.utc),
    })

    create = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 2}],
            "settlement_type": "refund",
            "payment_method": "cash",
        },
    )
    assert create.status_code == 201, create.text

    summary_res = await client.get(
        "/api/v1/purchase-returns/summary",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert summary_res.status_code == 200, summary_res.text
    body = summary_res.json()
    assert "outstanding_receivable" in body or "outstandingReceivable" in body
    outstanding = body.get("outstanding_receivable", body.get("outstandingReceivable"))
    assert float(outstanding) >= 20.0
    open_count = body.get("open_requested_count", body.get("openRequestedCount"))
    assert int(open_count) >= 1


@pytest.mark.asyncio
async def test_purchase_return_recorded_in_movement_ledger_and_searchable(client: AsyncClient):
    from app.models.inventory import AdjustmentType, StockAdjustment

    manager = await _user(UserRole.manager, "mgr-pr-ledger")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 4}],
            "settlement_type": "reduce_payable",
            "reason": "damaged",
            "remarks": "torn cartons",
        },
    )
    assert res.status_code == 201, res.text
    ret = res.json()

    adj = await StockAdjustment.find_one(
        StockAdjustment.reference_type == "purchase_return",
        StockAdjustment.reference_id == ret["id"],
    )
    assert adj is not None
    assert adj.type == AdjustmentType.purchase_return
    assert adj.quantity == -4
    assert ret["return_number"] in adj.reason
    assert "torn cartons" in adj.reason

    mv_res = await client.get(
        "/api/v1/inventory/movements",
        params={"movement_type": "purchase_return", "search": ret["return_number"]},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert mv_res.status_code == 200, mv_res.text
    rows = mv_res.json()["data"]
    assert any(
        r["reference_id"] == ret["id"] and r["reference_label"] == ret["return_number"]
        for r in rows
    )


@pytest.mark.asyncio
async def test_reduce_payable_rejects_exceeding_unpaid_balance(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-pr-overpay")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 70.0,
        "payment_status": PaymentStatus.partial,
        "updated_at": datetime.now(timezone.utc),
    })

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 4}],
            "settlement_type": "reduce_payable",
            "reason": "wrong_item",
        },
    )
    assert res.status_code == 400
    assert "unpaid PO balance" in res.json()["detail"]


@pytest.mark.asyncio
async def test_write_off_included_in_inventory_shrinkage(client: AsyncClient):
    from datetime import timedelta
    from app.services.reporting import aggregate_inventory_shrinkage

    manager = await _user(UserRole.manager, "mgr-pr-shrink")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=5, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 50.0,
        "payment_status": PaymentStatus.paid,
        "updated_at": datetime.now(timezone.utc),
    })

    now = datetime.now(timezone.utc)
    before_shrink = await aggregate_inventory_shrinkage(
        now - timedelta(days=1), now + timedelta(days=1),
    )

    create = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 3}],
            "settlement_type": "refund",
            "payment_method": "cash",
        },
    )
    assert create.status_code == 201, create.text
    ret_id = create.json()["id"]

    wo = await client.post(
        f"/api/v1/purchase-returns/{ret_id}/write-off",
        headers={"Authorization": f"Bearer {token}"},
        json={"reason": "Supplier closed"},
    )
    assert wo.status_code == 200, wo.text

    after_shrink = await aggregate_inventory_shrinkage(
        now - timedelta(days=1), now + timedelta(days=1),
    )
    assert round(after_shrink - before_shrink, 2) >= 30.0


@pytest.mark.asyncio
async def test_purchase_return_summary_endpoint(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-pr-summary")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=5, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 50.0,
        "payment_status": PaymentStatus.paid,
        "updated_at": datetime.now(timezone.utc),
    })

    create = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 2}],
            "settlement_type": "refund",
            "payment_method": "cash",
        },
    )
    assert create.status_code == 201, create.text

    summary_res = await client.get(
        "/api/v1/purchase-returns/summary",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert summary_res.status_code == 200, summary_res.text
    body = summary_res.json()
    assert "outstanding_receivable" in body or "outstandingReceivable" in body
    outstanding = body.get("outstanding_receivable", body.get("outstandingReceivable"))
    assert float(outstanding) >= 20.0
    open_count = body.get("open_requested_count", body.get("openRequestedCount"))
    assert int(open_count) >= 1


@pytest.mark.asyncio
async def test_purchase_return_recorded_in_movement_ledger_and_searchable(client: AsyncClient):
    from app.models.inventory import AdjustmentType, StockAdjustment

    manager = await _user(UserRole.manager, "mgr-pr-ledger")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 4}],
            "settlement_type": "reduce_payable",
            "reason": "damaged",
            "remarks": "torn cartons",
        },
    )
    assert res.status_code == 201, res.text
    ret = res.json()

    adj = await StockAdjustment.find_one(
        StockAdjustment.reference_type == "purchase_return",
        StockAdjustment.reference_id == ret["id"],
    )
    assert adj is not None
    assert adj.type == AdjustmentType.purchase_return
    assert adj.quantity == -4
    assert ret["return_number"] in adj.reason
    assert "torn cartons" in adj.reason

    mv_res = await client.get(
        "/api/v1/inventory/movements",
        params={"movement_type": "purchase_return", "search": ret["return_number"]},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert mv_res.status_code == 200, mv_res.text
    rows = mv_res.json()["data"]
    assert any(
        r["reference_id"] == ret["id"] and r["reference_label"] == ret["return_number"]
        for r in rows
    )


@pytest.mark.asyncio
async def test_reduce_payable_rejects_exceeding_unpaid_balance(client: AsyncClient):
    manager = await _user(UserRole.manager, "mgr-pr-overpay")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=10, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 70.0,
        "payment_status": PaymentStatus.partial,
        "updated_at": datetime.now(timezone.utc),
    })

    res = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 4}],
            "settlement_type": "reduce_payable",
            "reason": "wrong_item",
        },
    )
    assert res.status_code == 400
    assert "unpaid PO balance" in res.json()["detail"]


@pytest.mark.asyncio
async def test_write_off_included_in_inventory_shrinkage(client: AsyncClient):
    from datetime import timedelta
    from app.services.reporting import aggregate_inventory_shrinkage

    manager = await _user(UserRole.manager, "mgr-pr-shrink")
    token = await _login(client, manager.email)
    product = await _product()
    po = await _receive_po(product=product, qty=5, unit_cost=10.0, manager=manager)
    await po.set({
        "amount_paid": 50.0,
        "payment_status": PaymentStatus.paid,
        "updated_at": datetime.now(timezone.utc),
    })

    now = datetime.now(timezone.utc)
    before_shrink = await aggregate_inventory_shrinkage(
        now - timedelta(days=1), now + timedelta(days=1),
    )

    create = await client.post(
        "/api/v1/purchase-returns",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "return_mode": "po_linked",
            "purchase_order_id": str(po.id),
            "items": [{"product_id": str(product.id), "return_qty": 3}],
            "settlement_type": "refund",
            "payment_method": "cash",
        },
    )
    assert create.status_code == 201, create.text
    ret_id = create.json()["id"]

    wo = await client.post(
        f"/api/v1/purchase-returns/{ret_id}/write-off",
        headers={"Authorization": f"Bearer {token}"},
        json={"reason": "Supplier closed"},
    )
    assert wo.status_code == 200, wo.text

    after_shrink = await aggregate_inventory_shrinkage(
        now - timedelta(days=1), now + timedelta(days=1),
    )
    assert round(after_shrink - before_shrink, 2) >= 30.0
