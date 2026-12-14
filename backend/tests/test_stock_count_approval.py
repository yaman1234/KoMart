from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.models.product import Product
from app.models.stock_count import StockCount, StockCountItem, StockCountStatus
from app.services import stock_count as stock_count_service


class FakeStockCountCollection:
    async def update_one(self, *_args, **_kwargs):
        return SimpleNamespace(matched_count=1)


class FakeProductCollection:
    def __init__(self):
        self.update_many_call = None

    async def update_many(self, query, update):
        self.update_many_call = (query, update)
        return SimpleNamespace(modified_count=len(query["_id"]["$in"]))


class FakeProductQuery:
    def __init__(self, products):
        self.products = products

    async def to_list(self):
        return self.products


def _stock_count(items):
    return StockCount(
        id=ObjectId(),
        count_number="SC-2026-0001",
        status=StockCountStatus.submitted,
        items=items,
    )


@pytest.mark.asyncio
async def test_approval_discontinues_only_uncounted_products_with_zero_stock(monkeypatch):
    uncounted_with_stock_id = str(ObjectId())
    uncounted_zero_stock_id = str(ObjectId())
    counted_with_stock_id = str(ObjectId())
    adjusted_id = str(ObjectId())
    stock_count_collection = FakeStockCountCollection()
    product_collection = FakeProductCollection()
    product_find_query = {}

    monkeypatch.setattr(
        StockCount,
        "get_motor_collection",
        classmethod(lambda _cls: stock_count_collection),
    )
    monkeypatch.setattr(
        Product,
        "get_motor_collection",
        classmethod(lambda _cls: product_collection),
    )
    monkeypatch.setattr(
        Product,
        "find",
        classmethod(
            lambda _cls, query: (
                product_find_query.update(query)
                or FakeProductQuery([SimpleNamespace(id=ObjectId(uncounted_zero_stock_id))])
            )
        ),
    )

    async def save(_self):
        return None

    monkeypatch.setattr(StockCount, "save", save)
    adjust_stock = AsyncMock()
    monkeypatch.setattr(stock_count_service, "adjust_stock", adjust_stock)

    sc = _stock_count([
        StockCountItem(product_id=uncounted_with_stock_id, snapshot_qty=8),
        StockCountItem(product_id=uncounted_zero_stock_id, snapshot_qty=0),
        StockCountItem(product_id=counted_with_stock_id, snapshot_qty=5, physical_qty=5),
        StockCountItem(
            product_id=adjusted_id,
            snapshot_qty=3,
            adjusted_snapshot_qty=3,
            physical_qty=4,
            variance_qty=1,
        ),
    ])
    user = SimpleNamespace(name="Manager", id=ObjectId())

    await stock_count_service.approve_count(sc, user, discontinue_uncounted=True)

    query, update = product_collection.update_many_call
    assert {str(product_id) for product_id in query["_id"]["$in"]} == {uncounted_zero_stock_id}
    assert query["status"] == {"$ne": "discontinued"}
    assert update["$set"]["status"] == "discontinued"
    assert product_find_query["status"] == {"$ne": "discontinued"}
    assert sc.discontinued_product_ids == [uncounted_zero_stock_id]
    assert [call.args[0] for call in adjust_stock.await_args_list] == [adjusted_id]


@pytest.mark.asyncio
async def test_approval_keeps_product_statuses_by_default(monkeypatch):
    product_collection = FakeProductCollection()
    monkeypatch.setattr(
        StockCount,
        "get_motor_collection",
        classmethod(lambda _cls: FakeStockCountCollection()),
    )
    monkeypatch.setattr(
        Product,
        "get_motor_collection",
        classmethod(lambda _cls: product_collection),
    )

    async def save(_self):
        return None

    monkeypatch.setattr(StockCount, "save", save)
    monkeypatch.setattr(stock_count_service, "adjust_stock", AsyncMock())

    sc = _stock_count([
        StockCountItem(product_id=str(ObjectId()), snapshot_qty=8),
    ])
    user = SimpleNamespace(name="Manager", id=ObjectId())

    await stock_count_service.approve_count(sc, user)

    assert product_collection.update_many_call is None
