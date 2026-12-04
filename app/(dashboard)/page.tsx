export const dynamic = "force-dynamic";

import Link from "next/link";
import { Gauge, Plus } from "lucide-react";
import { getAnalyticsReport } from "@/lib/db/analytics";
import { getServiceStatusAllVehicles } from "@/lib/db/service";
import { getFleetNotifications } from "@/lib/db/notifications";
import { getTransactions } from "@/lib/db/transactions";
import { getActiveFleetMonthlyMileage } from "@/lib/db/mileage";
import { businessToday, type AnalyticsSearchParams } from "@/lib/date-ranges";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { FleetKPIs } from "@/components/dashboard/fleet-kpis";
import { FinancialOverview } from "@/components/dashboard/financial-overview";
import { FleetStatus } from "@/components/dashboard/fleet-status";
import { RecentTransactions } from "@/components/dashboard/recent-transactions";
import { UpcomingServices } from "@/components/dashboard/upcoming-services";
import { AlertsPanel } from "@/components/dashboard/alerts-panel";
import { LatestMileageTable } from "@/components/mileage/latest-mileage-table";

export default async function DashboardPage(props: {
  searchParams: Promise<AnalyticsSearchParams & { allowanceMonth?: string }>;
}) {
  const searchParams = await props.searchParams;
  
  // Fetch all necessary dashboard data
  const serviceRead = getServiceStatusAllVehicles();
  const [report, services, notifications, transactionsData, monthlyAllowance] = await Promise.all([
    getAnalyticsReport(searchParams),
    serviceRead,
    getFleetNotifications(serviceRead).then(items => items.filter(item => !item.href.startsWith("/rent-to-own"))),
    getTransactions({ limit: 10 }), // fetch recent transactions
    getActiveFleetMonthlyMileage(searchParams.allowanceMonth),
  ]);

  const activeCount = report.vehicles.filter((vehicle) => vehicle.active).length;
  const attentionCount = new Set(notifications.filter((item) => item.vehicleId && item.priority !== "info").map((item) => item.vehicleId)).size;
  const inactiveCount = report.vehicles.length - activeCount;

  const todayFormatted = businessToday().toLocaleDateString("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <div className="space-y-6 flex flex-col w-full animate-fade-in">
      {/* SECTION 1: Compact page header */}
      <PageHeader title="Dashboard" description={todayFormatted}>
        <Button asChild variant="outline">
          <Link href="/mileage/new">
            <Gauge className="h-4 w-4" aria-hidden="true" />
            Log Mileage
          </Link>
        </Button>
        <Button asChild>
          <Link href="/transactions/new">
            <Plus className="h-4 w-4" aria-hidden="true" />
            Log Transaction
          </Link>
        </Button>
      </PageHeader>

      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-xl font-semibold">Needs attention</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2">{notifications.filter(item => item.priority !== 'info').slice(0, 8).map(item => <li key={item.id} className="rounded-lg border border-border p-3"><Link className="font-semibold underline" href={item.href}>{item.title}</Link><p className="mt-2 text-sm text-muted">{item.description}</p>{item.vehicleId && <Link className="mt-3 inline-block text-sm underline" href={`/transactions/new?vehicleId=${item.vehicleId}`}>Add payment or expense</Link>}</li>)}</ul>
        <Link className="mt-4 inline-block text-sm underline" href="/alerts">View all alerts</Link>
      </section>
      {/* SECTION 2: Fleet KPI cards */}
      <FleetKPIs 
        total={report.vehicles.length}
        active={activeCount}
        attention={attentionCount}
        inactive={inactiveCount}
      />

      {/* SECTION 2.5: Top Main Table — Active Fleet Monthly Mileage (8,000 km Limit & Driver Fines) */}
      <LatestMileageTable summary={monthlyAllowance} viewAllHref="/mileage" />

      {/* SECTION 3 & 4: Financial Overview (with chart) + Fleet Status */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <FinancialOverview report={{ current: { totals: report.current.totals, monthly: report.current.monthly }, previous: { totals: report.previous.totals } }} />
        <FleetStatus 
          total={report.vehicles.length}
          active={activeCount}
          attention={attentionCount}
          inactive={inactiveCount}
          recentVehicles={report.vehicles.map(({ id, make, model, active, currentMileageKm }) => ({ id, make, model, active, currentMileageKm }))}
        />
      </div>

      {/* SECTION 5, 6, 7: Bottom Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <RecentTransactions transactions={transactionsData.items} />
        <UpcomingServices services={services} />
        <AlertsPanel alerts={notifications} />
      </div>
    </div>
  );
}
