import { normalRentalVehicles } from '@/lib/db/module-scope';
import { parsePageListQuery } from "@/lib/query-filters";
export const dynamic = "force-dynamic";

import Link from "next/link";
import { Plus, Download } from "lucide-react";
import { getTransactions, getTransactionById } from "@/lib/db/transactions";
import { getRecordAttributions } from "@/lib/audit";
import { prisma } from "@/lib/db/client";
import { isAdminSession } from "@/lib/api-response";
import { Button } from "@/components/ui/button";
import { TransactionFilters } from "@/components/transactions/transaction-filters";
import { TransactionTable } from "@/components/transactions/transaction-table";
import { Pagination } from "@/components/shared/pagination";
import { PageHeader } from "@/components/shared/page-header";
import { DEFAULT_PAGE_SIZE } from "@/lib/constants";

interface TransactionsPageProps {
  searchParams: Promise<{
    vehicleId?: string | string[];
    category?: string | string[];
    dateFrom?: string;
    dateTo?: string;
    search?: string;
    page?: string;
    sortBy?: string;
    sortDir?: string;
    txId?: string;
  }>;
}

export default async function TransactionsPage(props: TransactionsPageProps) {
  const searchParams = await props.searchParams;
  const { filters, error: filterError } = parsePageListQuery(searchParams);
  const vehicleId = filters.vehicleId ?? [];
  const category = filters.category ?? [];
  const page = filters.page;

  const [isAdmin, vehicles, result, specificTx] = await Promise.all([
    isAdminSession(),
    prisma.vehicle.findMany({ where: { active: true, deletedAt: null, ...normalRentalVehicles }, select: { id: true, registration: true }, orderBy: { id: "asc" } }),
    getTransactions({
      vehicleId: vehicleId.length ? vehicleId : undefined,
      category: category.length ? category : undefined,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      search: filters.search,
      page,
      limit: DEFAULT_PAGE_SIZE,
      sortBy: searchParams.sortBy,
      sortDir: searchParams.sortDir === "asc" ? "asc" : "desc",
    }),
    searchParams.txId ? getTransactionById(searchParams.txId) : Promise.resolve(null),
  ]);

  if (specificTx && !result.items.some((t) => t.id === specificTx.id)) {
    result.items.unshift(specificTx);
  }

  const attributions = await getRecordAttributions(
    "TRANSACTION",
    result.items.map((t) => t.id)
  );

  const exportParams = new URLSearchParams();
  for (const v of vehicleId) exportParams.append("vehicleId", v);
  for (const c of category) exportParams.append("category", c);
  if (searchParams.dateFrom) exportParams.set("dateFrom", searchParams.dateFrom);
  if (searchParams.dateTo) exportParams.set("dateTo", searchParams.dateTo);
  if (searchParams.search) exportParams.set("search", searchParams.search);

  return (
    <div className="space-y-6">
      {filterError && <p role="alert" className="rounded-lg border border-status-error p-4 text-status-error">{filterError}</p>}
      <PageHeader title="Transactions" description={`${result.total} total`}>
        <Button asChild variant="outline">
          <a href={`/api/transactions/export?${exportParams.toString()}`}>
            <Download className="h-4 w-4" />
            Export CSV
          </a>
        </Button>
        <Button asChild>
          <Link href="/transactions/new">
            <Plus className="h-4 w-4" />
            Add Transaction
          </Link>
        </Button>
      </PageHeader>

      <TransactionFilters vehicles={vehicles} />
      <TransactionTable
        transactions={result.items}
        vehicles={vehicles}
        initialEditingId={isAdmin ? searchParams.txId : undefined}
        isAdmin={isAdmin}
        attributions={attributions}
      />
      <Pagination page={result.page} limit={result.limit} total={result.total} />
    </div>
  );
}
