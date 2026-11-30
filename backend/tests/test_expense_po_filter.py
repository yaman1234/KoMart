from app.routers.expenses import _build_expense_filter


def test_expense_filter_matches_purchase_order_id():
    assert _build_expense_filter(purchase_order_id="po-123") == {
        "purchase_order_id": "po-123",
    }
