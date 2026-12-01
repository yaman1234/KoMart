import { useEffect } from "react";
import { useListState, stringParam, pageParam, pageSizeParam, enumParam } from "@/hooks/useListState";

import {
  Box,
  Button,
  Chip,
  MenuItem,
  TextField,
  Typography,
} from "@mui/material";

import AddIcon from "@mui/icons-material/Add";

import RestartAltIcon from "@mui/icons-material/RestartAlt";

import ShoppingCartIcon from "@mui/icons-material/ShoppingCart";

import PaymentsIcon from "@mui/icons-material/Payments";

import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";

import LocalShippingIcon from "@mui/icons-material/LocalShipping";

import BlockIcon from "@mui/icons-material/Block";

import { StatCard } from "@/components/common/StatCard";
import { NepaliAwareDatePicker } from "@/components/common/NepaliAwareDatePicker";

import { useNavigate } from "react-router-dom";

import { SearchBar } from "@/components/common/SearchBar";

import { DataTable, type Column } from "@/components/tables/DataTable";

import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";

import { formatCurrency, canManagePurchaseOrders } from "@/utils";

import { useFormatDate } from "@/hooks/useFormatDate";

import { PO_PAYMENT_STATUS_LABELS, PO_STATUS_LABELS } from "@/constants";

import type {
  PurchaseOrder,
  PurchaseOrderPaymentStatus,
  PurchaseOrderStatus,
} from "@/types";

import { useAuthStore } from "@/store";

const STATUS_COLORS: Record<
  PurchaseOrderStatus,
  "default" | "warning" | "info" | "success" | "error"
> = {
  draft: "default",

  ordered: "warning",

  partial: "info",

  received: "success",

  cancelled: "error",
};

const PAYMENT_COLORS: Record<
  PurchaseOrderPaymentStatus,
  "default" | "warning" | "success"
> = {
  unpaid: "default",

  partial: "warning",

  paid: "success",
};

const PO_STATUS_OPTIONS: PurchaseOrderStatus[] = [
  "draft",

  "ordered",

  "partial",

  "received",

  "cancelled",
];

const PO_PAYMENT_OPTIONS: PurchaseOrderPaymentStatus[] = [
  "unpaid",

  "partial",

  "paid",
];

const SORT_KEY_MAP: Record<string, string> = {
  orderNumber: "order_number",

  supplierName: "supplier_name",

  billNumber: "bill_number",

  status: "status",

  paymentStatus: "payment_status",

  items: "items_count",

  totalAmount: "total_amount",

  amountPaid: "amount_paid",

  orderedBy: "ordered_by",

  createdAt: "created_at",

  receivedDate: "received_date",

  expectedDelivery: "expected_delivery",
};

export function PurchaseOrdersPage() {
  const navigate = useNavigate();

  const formatDate = useFormatDate();

  const user = useAuthStore((s) => s.user);

  const canManage = canManagePurchaseOrders(user?.role);

  const { filters, setFilter, setFilters, resetFilters, clampPage } = useListState({
    routePrefix: "/purchase-orders",
    schema: {
      search: stringParam(""),
      page: pageParam(0),
      pageSize: pageSizeParam(10),
      status: enumParam(["", ...PO_STATUS_OPTIONS] as const, ""),
      paymentStatus: enumParam(["", ...PO_PAYMENT_OPTIONS] as const, ""),
      startDate: stringParam(""),
      endDate: stringParam(""),
      sortBy: stringParam("createdAt"),
      sortOrder: enumParam(["asc", "desc"] as const, "desc"),
    },
  });

  const { search, page, pageSize, status, paymentStatus, startDate, endDate, sortBy, sortOrder } = filters;



// resetFilters provided by useListState

  const handleSort = (key: string) => {
    if (sortBy === key) {
      setFilters({ sortOrder: sortOrder === "asc" ? "desc" : "asc", page: 0 });
    } else {
      setFilters({ sortBy: key, sortOrder: "desc", page: 0 });
    }
  };

  const { data, isLoading } = usePurchaseOrders({
    search,

    page: page + 1,

    pageSize,

    status: status || undefined,

    paymentStatus: paymentStatus || undefined,

    startDate: startDate || undefined,

    endDate: endDate || undefined,

    sortBy: SORT_KEY_MAP[sortBy] ?? "created_at",

    sortOrder,

    lean: true,

    includeSummary: true,
  });

  useEffect(() => {
    clampPage(data?.total);
  }, [clampPage, data?.total]);

  const rows = data?.data ?? [];

  const columns: Column<PurchaseOrder>[] = [
    {
      id: "sn",

      label: "SN",

      align: "center",

      minWidth: 48,

      render: (_, index) => index + 1,
    },

    {
      id: "orderNumber",

      label: "PO Number",

      minWidth: 140,

      accessor: "orderNumber",

      sortable: true,

      sortKey: "orderNumber",
    },

    {
      id: "supplier",

      label: "Supplier",

      accessor: "supplierName",

      sortable: true,

      sortKey: "supplierName",
    },

    {
      id: "billNumber",

      label: "Bill No",

      minWidth: 120,

      sortable: true,

      sortKey: "billNumber",

      render: (row) => (row.billNumber?.trim() ? row.billNumber : "—"),
    },

    {
      id: "status",

      label: "Status",

      sortable: true,

      sortKey: "status",

      render: (row) => (
        <Chip
          label={PO_STATUS_LABELS[row.status] ?? row.status}

          color={STATUS_COLORS[row.status]}

          size="small"
        />
      ),
    },

    {
      id: "payment",

      label: "Payment",

      sortable: true,

      sortKey: "paymentStatus",

      render: (row) => {
        const pay = row.paymentStatus ?? "unpaid";

        return (
          <Chip
            label={PO_PAYMENT_STATUS_LABELS[pay] ?? pay}

            color={PAYMENT_COLORS[pay]}

            size="small"

            variant="outlined"
          />
        );
      },
    },

    {
      id: "items",

      label: "Items",

      align: "right",

      sortable: true,

      sortKey: "items",

      render: (row) => row.itemsCount ?? row.items.length,
    },

    {
      id: "total",

      label: "Total",

      align: "right",

      sortable: true,

      sortKey: "totalAmount",

      render: (row) => formatCurrency(row.totalAmount),
    },

    {
      id: "paid",

      label: "Paid",

      align: "right",

      sortable: true,

      sortKey: "amountPaid",

      render: (row) => formatCurrency(row.amountPaid ?? 0),
    },

    {
      id: "due",

      label: "Due",

      align: "right",

      render: (row) => {
        if (row.status !== "received") {
          return (
            <Typography variant="body2" color="text.secondary">
              —
            </Typography>
          );
        }

        const due = Math.max(
          0,
          Math.round((row.totalAmount - (row.amountPaid ?? 0)) * 100) / 100,
        );

        if (due <= 0) {
          return (
            <Typography
              variant="body2"
              color="success.main"
              sx={{ fontWeight: 600 }}
            >
              Rs. 0.00
            </Typography>
          );
        }

        return (
          <Typography
            variant="body2"
            color="error.main"
            sx={{ fontWeight: 700 }}
          >
            {formatCurrency(due)}
          </Typography>
        );
      },
    },

    {
      id: "orderedBy",

      label: "Ordered By",

      sortable: true,

      sortKey: "orderedBy",

      render: (row) => row.orderedBy ?? "—",
    },

    {
      id: "created",

      label: "Created Date",

      sortable: true,

      sortKey: "createdAt",

      render: (row) => formatDate(row.createdAt),
    },

    {
      id: "receivedDate",

      label: "Received Date",

      sortable: true,

      sortKey: "receivedDate",

      render: (row) => (row.receivedDate ? formatDate(row.receivedDate) : "—"),
    },
  ];

  return (
    <Box>
      <Box
        sx={{
          display: "flex",

          justifyContent: "flex-end",

          alignItems: "center",

          mb: 2,
        }}
      >
        {canManage && (
          <Button
            variant="contained"

            startIcon={<AddIcon />}

            onClick={() => navigate("/purchase-orders/new")}
          >
            Create Order
          </Button>
        )}
      </Box>

      {/* KPI Cards */}

      <Box
        sx={{
          display: "grid",

          gridTemplateColumns: {
            xs: "repeat(2, 1fr)",

            sm: "repeat(3, 1fr)",

            md: "repeat(5, 1fr)",
          },

          gap: 1.5,

          mb: 2.5,
        }}
      >
        <StatCard
          title="Total Purchases"

          value={formatCurrency(
            data?.summary?.totalPurchasesAmount ??
              data?.receivedTotalAmount ??
              0,
          )}

          subtitle={`${data?.summary?.totalPurchasesCount ?? 0} active orders`}

          icon={<ShoppingCartIcon />}

          color="primary.main"

          loading={isLoading}

          onClick={() => {
            setFilters({ status: "", paymentStatus: "", page: 0 });
          }}

          sx={{
            cursor: "pointer",

            transition: "all 0.15s ease",

            ...(!status &&
              !paymentStatus && {
                outline: "2px solid",

                outlineColor: "primary.main",

                boxShadow: 2,
              }),
          }}
        />

        <StatCard
          title="Total Paid"

          value={formatCurrency(data?.summary?.totalPaidAmount ?? 0)}

          subtitle="Paid to suppliers"

          icon={<PaymentsIcon />}

          color="#1b5e20"

          gradient={["rgba(46, 125, 50, 0.12)", "rgba(46, 125, 50, 0.02)"]}

          loading={isLoading}

          onClick={() => {
            setFilters({ paymentStatus: paymentStatus === "paid" ? "" : "paid", page: 0 });
          }}

          sx={{
            cursor: "pointer",

            transition: "all 0.15s ease",

            ...(paymentStatus === "paid" && {
              outline: "2px solid",

              outlineColor: "#2e7d32",

              boxShadow: 2,
            }),
          }}
        />

        <StatCard
          title="Amount Due"

          value={formatCurrency(
            data?.summary?.amountDue ?? data?.outstandingAmount ?? 0,
          )}

          subtitle={`${data?.summary?.amountDueCount ?? 0} received with balance`}

          icon={<AccountBalanceWalletIcon />}

          color="#b26a00"

          gradient={["rgba(245, 124, 0, 0.14)", "rgba(245, 124, 0, 0.02)"]}

          loading={isLoading}

          onClick={() => {
            if (status === "received" && paymentStatus === "unpaid") { setFilters({ status: "", paymentStatus: "", page: 0 }); } else { setFilters({ status: "received", paymentStatus: "unpaid", page: 0 }); }
          }}

          sx={{
            cursor: "pointer",

            transition: "all 0.15s ease",

            ...(status === "received" &&
              (paymentStatus === "unpaid" || paymentStatus === "partial") && {
                outline: "2px solid",

                outlineColor: "#ed6c02",

                boxShadow: 2,
              }),
          }}
        />

        <StatCard
          title="Pending Delivery"

          value={`${data?.summary?.pendingDeliveryCount ?? 0} orders`}

          subtitle={`${formatCurrency(data?.summary?.pendingDeliveryAmount ?? 0)} in-transit`}

          icon={<LocalShippingIcon />}

          color="#0288d1"

          gradient={["rgba(2, 136, 209, 0.12)", "rgba(2, 136, 209, 0.02)"]}

          loading={isLoading}

          onClick={() => {
            setFilters({ status: status === "ordered" ? "" : "ordered", page: 0 });
          }}

          sx={{
            cursor: "pointer",

            transition: "all 0.15s ease",

            ...(status === "ordered" && {
              outline: "2px solid",

              outlineColor: "#0288d1",

              boxShadow: 2,
            }),
          }}
        />

        <StatCard
          title="Cancelled"

          value={formatCurrency(data?.summary?.cancelledAmount ?? 0)}

          subtitle={`${data?.summary?.cancelledCount ?? 0} aborted`}

          icon={<BlockIcon />}

          color="#c62828"

          gradient={["rgba(211, 47, 47, 0.12)", "rgba(211, 47, 47, 0.02)"]}

          loading={isLoading}

          onClick={() => {
            setFilters({ status: status === "cancelled" ? "" : "cancelled", page: 0 });
          }}

          sx={{
            cursor: "pointer",

            transition: "all 0.15s ease",

            ...(status === "cancelled" && {
              outline: "2px solid",

              outlineColor: "#d32f2f",

              boxShadow: 2,
            }),
          }}
        />
      </Box>

      <Box
        sx={{
          display: "flex",
          gap: { xs: 1.5, sm: 2 },
          mb: 2,
          flexWrap: "wrap",
          alignItems: "center",
        }}
      >
        <Box sx={{ flex: { xs: "1 1 100%", md: "1 1 220px" }, minWidth: 0 }}>
          <SearchBar
            value={search}

            onChange={(v) => {
              setFilter("search", v);
            }}

            placeholder="Search by PO number or supplier..."
          />
        </Box>

        <TextField
          select

          size="small"

          label="Status"

          value={status}

          onChange={(e) => {
            setFilter("status", e.target.value as PurchaseOrderStatus | "");
          }}

          sx={{ flex: { xs: "1 1 calc(50% - 6px)", sm: "0 0 auto" }, minWidth: { xs: 0, sm: 170 } }}
        >
          <MenuItem value="">All statuses</MenuItem>

          {PO_STATUS_OPTIONS.map((value) => (
            <MenuItem key={value} value={value}>
              {PO_STATUS_LABELS[value]}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select

          size="small"

          label="Payment"

          value={paymentStatus}

          onChange={(e) => {
            setFilter("paymentStatus", e.target.value as PurchaseOrderPaymentStatus | "");
          }}

          sx={{ flex: { xs: "1 1 calc(50% - 6px)", sm: "0 0 auto" }, minWidth: { xs: 0, sm: 160 } }}
        >
          <MenuItem value="">All payments</MenuItem>

          {PO_PAYMENT_OPTIONS.map((value) => (
            <MenuItem key={value} value={value}>
              {PO_PAYMENT_STATUS_LABELS[value]}
            </MenuItem>
          ))}
        </TextField>

        <Box sx={{ width: { xs: "calc(50% - 6px)", sm: 165 }, minWidth: 0 }}>
          <NepaliAwareDatePicker
            label="From"
            value={startDate}
            onChange={(d) => setFilters({ startDate: d, page: 0 })}
            size="small"
            fullWidth
          />
        </Box>

        <Box sx={{ width: { xs: "calc(50% - 6px)", sm: 165 }, minWidth: 0 }}>
          <NepaliAwareDatePicker
            label="To"
            value={endDate}
            onChange={(d) => setFilters({ endDate: d, page: 0 })}
            size="small"
            fullWidth
          />
        </Box>

        <Button
          size="small"

          variant="outlined"

          startIcon={<RestartAltIcon />}

          onClick={() => resetFilters()}
        >
          Reset filters
        </Button>
      </Box>

      <DataTable
        columns={columns}

        rows={rows}

        loading={isLoading}

        page={page}

        pageSize={pageSize}
        onPageSizeChange={(size) => setFilters({ pageSize: size, page: 0 })}

        total={data?.total}

        onPageChange={(p) => setFilter("page", p)}

        getRowId={(r) => r.id}

        onRowClick={(r) => navigate(`/purchase-orders/${r.id}`)}

        sortBy={sortBy}

        sortOrder={sortOrder}

        onSort={handleSort}
      />
    </Box>
  );
}
