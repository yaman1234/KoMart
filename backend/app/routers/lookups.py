"""Consolidated selective lookup endpoint for static/reference dropdown data."""

import asyncio
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.auth.dependencies import get_current_user
from app.models.category import Category
from app.models.expense_category import ExpenseCategoryDoc
from app.models.supplier import Supplier
from app.models.uom import Uom
from app.models.user import User, UserRole
from app.services.response_cache import get_cached, set_cached

router = APIRouter(prefix="/lookups", tags=["Lookups"])

_ALLOWED_INCLUDES = {
    "categories",
    "suppliers",
    "uoms",
    "expense_categories",
    "assignable_users",
}
_LOOKUPS_TTL = 120


async def _fetch_categories() -> list[dict[str, Any]]:
    docs = await (
        Category.get_motor_collection()
        .find({"is_active": True}, {"name": 1, "code": 1})
        .sort("name", 1)
        .to_list(length=None)
    )
    return [{"id": str(d["_id"]), "name": d.get("name", ""), "code": d.get("code", "")} for d in docs]


async def _fetch_suppliers() -> list[dict[str, Any]]:
    docs = await (
        Supplier.get_motor_collection()
        .find({}, {"name": 1})
        .sort("name", 1)
        .to_list(length=None)
    )
    return [{"id": str(d["_id"]), "name": d.get("name", "")} for d in docs]


async def _fetch_uoms() -> list[dict[str, Any]]:
    docs = await (
        Uom.get_motor_collection()
        .find({"is_active": True}, {"code": 1, "label": 1})
        .sort("label", 1)
        .to_list(length=None)
    )
    return [{"id": str(d["_id"]), "code": d.get("code", ""), "label": d.get("label", "")} for d in docs]


async def _fetch_expense_categories() -> list[dict[str, Any]]:
    docs = await (
        ExpenseCategoryDoc.get_motor_collection()
        .find({"is_active": True}, {"code": 1, "label": 1})
        .sort("label", 1)
        .to_list(length=None)
    )
    return [{"id": str(d["_id"]), "code": d.get("code", ""), "label": d.get("label", "")} for d in docs]


async def _fetch_assignable_users() -> list[dict[str, Any]]:
    allowed = [UserRole.admin.value, UserRole.manager.value, UserRole.cashier.value]
    docs = await (
        User.get_motor_collection()
        .find({"is_active": True, "role": {"$in": allowed}}, {"name": 1, "role": 1})
        .sort("name", 1)
        .to_list(length=None)
    )
    return [{"id": str(d["_id"]), "name": d.get("name", ""), "role": d.get("role", "")} for d in docs]


_FETCHERS = {
    "categories": _fetch_categories,
    "suppliers": _fetch_suppliers,
    "uoms": _fetch_uoms,
    "expense_categories": _fetch_expense_categories,
    "assignable_users": _fetch_assignable_users,
}


@router.get("")
async def get_lookups(
    include: str = Query(
        "categories,uoms",
        description="Comma-separated lookup keys: categories,suppliers,uoms,expense_categories,assignable_users",
    ),
    current_user: User = Depends(get_current_user),
):
    requested = [k.strip() for k in include.split(",") if k.strip()]
    invalid = [k for k in requested if k not in _ALLOWED_INCLUDES]
    if invalid:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported lookup keys: {', '.join(invalid)}",
        )

    unique_keys = sorted(set(requested))
    if "assignable_users" in unique_keys and current_user.role not in (UserRole.admin, UserRole.manager):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Manager or admin access required for assignable_users lookup",
        )

    if not unique_keys:
        return {}

    cache_key = f"lookups:{','.join(unique_keys)}"
    cached = await get_cached(cache_key)
    if cached is not None:
        return cached

    results = await asyncio.gather(*[_FETCHERS[k]() for k in unique_keys])
    payload = dict(zip(unique_keys, results))
    await set_cached(cache_key, payload, ttl_seconds=_LOOKUPS_TTL)
    return payload
