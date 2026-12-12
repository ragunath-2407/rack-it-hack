import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

export function HealthStatusLabel({ status }: { status: string }) {
  if (status === 'Critical' || status === 'Critical Risk') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FCA5A5] whitespace-nowrap">
        <AlertOctagon className="h-3.5 w-3.5 text-[#EF4444]" />
        {status}
      </span>
    );
  }
  if (status === 'Warning' || status === 'High' || status === 'High Risk' || status === 'Medium Risk') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FCD34D] whitespace-nowrap">
        <AlertTriangle className="h-3.5 w-3.5 text-[#F59E0B]" />
        {status}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#69DDB2] whitespace-nowrap">
      <CheckCircle2 className="h-3.5 w-3.5 text-[#69DDB2]" />
      {status}
    </span>
  );
}

export function DataSourceLabel({ source }: { source?: string }) {
  const label =
    source === 'simulation'
      ? 'Demo Simulation'
      : source === 'csv_upload'
        ? 'CSV Dataset'
        : 'Manual Entry';
  return (
    <span className="inline-flex items-center gap-1 text-xs text-[#9AB8AE] whitespace-nowrap">
      <Info className="h-3 w-3 text-[#69DDB2]/70" />
      {label}
    </span>
  );
}
