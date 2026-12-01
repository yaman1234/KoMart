"""Regression and contract tests for API optimization endpoints and caching."""

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient

from app.auth.jwt import create_access_token, hash_password
from app.database import init_db
from app.main import app
from app.models.category import Category
from app.models.product import Product
from app.models.purchase_price_history import PurchasePriceHistory
from app.models.supplier import Supplier
from app.models.uom import Uom
from app.models.user import User, UserRole


@pytest.fixture(autouse=True)
async def setup_db():
    await init_db(sync_indexes=False)


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


def _auth_header(user: User) -> dict[str, str]:
    token = create_access_token({"sub": str(user.id), "role": user.role.value})
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_product_batch_endpoints_and_existing_keys(client: AsyncClient):
    key = uuid4().hex[:8]
    manager = User(
        name="Opt Manager",
        email=f"opt-mgr-{key}@komart.test",
        hashed_password=hash_password("Pass123!"),
        role=UserRole.manager,
    )
    await manager.insert()
    p1 = Product(
        name=f"Opt Snack A {key}",
        sku=f"OPT-A-{key}",
        cost_price=50.0,
        selling_price=80.0,
    )
    p2 = Product(
        name=f"Opt Snack B {key}",
        sku=f"OPT-B-{key}",
        cost_price=60.0,
        selling_price=95.0,
    )
    await p1.insert()
    await p2.insert()

    h1 = PurchasePriceHistory(
        product_id=str(p1.id),
        quantity=10,
        unit_cost=48.5,
        order_number=f"PO-{key}",
        purchased_at=datetime.now(timezone.utc),
    )
    await h1.insert()

    headers = _auth_header(manager)
    try:
        keys_res = await client.get("/api/v1/products/existing-keys", headers=headers)
        assert keys_res.status_code == 200, keys_res.text
        keys_body = keys_res.json()
        assert p1.name in keys_body["names"]
        assert p1.sku in keys_body["skus"]

        labels_res = await client.get(
            "/api/v1/products/labels",
            params={"ids": f"{p1.id},{p2.id},invalid-id"},
            headers=headers,
        )
        assert labels_res.status_code == 200, labels_res.text
        labels = {row["id"]: row for row in labels_res.json()}
        assert labels[str(p1.id)]["name"] == p1.name
        assert labels[str(p2.id)]["sku"] == p2.sku

        costs_res = await client.get(
            "/api/v1/products/last-purchase-unit-costs",
            params={"ids": f"{p1.id},{p2.id}"},
            headers=headers,
        )
        assert costs_res.status_code == 200, costs_res.text
        costs = costs_res.json()
        assert costs[str(p1.id)]["unit_cost"] == 48.5
        assert costs[str(p1.id)]["order_number"] == f"PO-{key}"
        assert costs[str(p2.id)]["unit_cost"] is None
    finally:
        await h1.delete()
        await p1.delete()
        await p2.delete()
        await manager.delete()


@pytest.mark.asyncio
async def test_suppliers_lean_and_lookups_rbac_and_cache_invalidation(client: AsyncClient):
    key = uuid4().hex[:8]
    manager = User(
        name="Lookup Mgr",
        email=f"lkp-mgr-{key}@komart.test",
        hashed_password=hash_password("Pass123!"),
        role=UserRole.manager,
    )
    cashier = User(
        name="Lookup Cashier",
        email=f"lkp-csh-{key}@komart.test",
        hashed_password=hash_password("Pass123!"),
        role=UserRole.cashier,
    )
    await manager.insert()
    await cashier.insert()

    sup = Supplier(
        name=f"Opt Supplier {key}",
        country="South Korea",
        contact_person=f"Contact {key}",
        phone="9800000000",
        address="Seoul",
    )
    await sup.insert()
    cat = Category(name=f"OptCat {key}", code=str(int(key[:2], 16) % 89 + 10))
    await cat.insert()
    uom = Uom(code=f"u{key[:4]}", label=f"Unit {key[:4]}")
    await uom.insert()

    mgr_headers = _auth_header(manager)
    csh_headers = _auth_header(cashier)
    try:
        sup_res = await client.get(
            "/api/v1/suppliers",
            params={"lean": "true", "search": key, "page_size": 20},
            headers=mgr_headers,
        )
        assert sup_res.status_code == 200, sup_res.text
        assert any(s["id"] == str(sup.id) for s in sup_res.json()["data"])

        # Cashier cannot request assignable_users via /lookups
        denied = await client.get(
            "/api/v1/lookups",
            params={"include": "categories,assignable_users"},
            headers=csh_headers,
        )
        assert denied.status_code == 403

        # Invalid key rejected
        bad = await client.get(
            "/api/v1/lookups",
            params={"include": "categories,nonexistent"},
            headers=mgr_headers,
        )
        assert bad.status_code == 400

        # Valid lookup returns requested keys
        lkp = await client.get(
            "/api/v1/lookups",
            params={"include": "categories,suppliers,uoms,assignable_users"},
            headers=mgr_headers,
        )
        assert lkp.status_code == 200, lkp.text
        body = lkp.json()
        assert set(body.keys()) == {"categories", "suppliers", "uoms", "assignable_users"}
        assert any(c["id"] == str(cat.id) for c in body["categories"])
        assert any(s["id"] == str(sup.id) for s in body["suppliers"])
        assert any(u["id"] == str(uom.id) for u in body["uoms"])

        # Cache invalidation on category update
        patch_res = await client.patch(
            f"/api/v1/categories/{cat.id}",
            json={"name": f"OptCatRenamed {key}"},
            headers=mgr_headers,
        )
        assert patch_res.status_code == 200, patch_res.text
        cats_after = await client.get("/api/v1/categories", headers=mgr_headers)
        assert cats_after.status_code == 200
        assert any(c["name"] == f"OptCatRenamed {key}" for c in cats_after.json())
    finally:
        await uom.delete()
        await cat.delete()
        await sup.delete()
        await manager.delete()
        await cashier.delete()
