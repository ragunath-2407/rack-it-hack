import { PublicNavbar } from '../components/PublicNavbar';
import { Award, Cpu, Layers, Target, Users } from 'lucide-react';

export function AboutPage() {
  const members = [
    { name: 'Praveen G', role: 'Team Leader · System Architecture & ML Pipeline' },
    { name: 'Ragunath M', role: 'Team Member · Backend APIs & Database Engineering' },
    { name: 'Pranesh Y', role: 'Team Member · Frontend Dashboard & Data Visualization' },
    { name: 'Prithiv S', role: 'Team Member · Sensor Ingestion, Testing & Deployment' },
  ];

  return (
    <div className="min-h-screen bg-[#071D18] text-[#F4FBF8]">
      <PublicNavbar />

      <main className="mx-auto max-w-7xl px-6 py-16 space-y-16">
        {/* Header */}
        <section className="max-w-3xl">
          <p className="text-xs font-medium text-[#69DDB2]">Open Innovation · Team Synergy-X</p>
          <h1 className="mt-2 font-display text-4xl font-bold text-[#F4FBF8] [text-wrap:balance]">
            About PredictIQ
          </h1>
          <p className="mt-4 text-base text-[#B8D1C8] leading-relaxed">
            PredictIQ is an accessible, AI-powered predictive maintenance platform built to help small factories, workshops, and laboratories detect equipment degradation before costly breakdowns happen.
          </p>
        </section>

        {/* Problem vs Solution */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-[#204C40] bg-[#102B24] p-7">
            <Target className="h-6 w-6 text-[#F59E0B]" />
            <h2 className="mt-4 font-display text-xl font-semibold text-[#F4FBF8]">The Problem &amp; Existing Limitations</h2>
            <p className="mt-3 text-sm text-[#B8D1C8] leading-relaxed">
              Small manufacturing units often repair machinery only after unexpected failure. Traditional maintenance relies on rigid calendar schedules, static threshold alarms, or expensive proprietary enterprise platforms.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-[#C6DDD5] list-disc pl-5">
              <li>Static thresholds miss subtle multi-sensor drift and generate false alarms.</li>
              <li>Calendar-based servicing replaces healthy components too early or fails too late.</li>
              <li>Enterprise IoT suites require costly hardware lock-in and lack machine-specific learning.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-[#204C40] bg-[#102B24] p-7">
            <Cpu className="h-6 w-6 text-[#69DDB2]" />
            <h2 className="mt-4 font-display text-xl font-semibold text-[#F4FBF8]">Our Proposed Solution &amp; Innovation</h2>
            <p className="mt-3 text-sm text-[#B8D1C8] leading-relaxed">
              PredictIQ learns each individual machine’s normal operating signature from historical or live readings, scores anomalies using Isolation Forest, and closes the loop with technician feedback.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-[#C6DDD5] list-disc pl-5">
              <li>Hardware-agnostic ingestion via CSV upload, manual logging, or simulation mode.</li>
              <li>Clear distinction between unsupervised anomaly scores and calibrated failure probabilities.</li>
              <li>Gated feedback retraining: operators confirm real failures vs. false alarms to retrain and validate models safely.</li>
            </ul>
          </div>
        </section>

        {/* Team Synergy-X */}
        <section>
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#69DDB2]">
            <Users className="h-4 w-4" />
            <span>Team Synergy-X</span>
          </div>
          <h2 className="mt-2 font-display text-2xl font-semibold text-[#F4FBF8]">Project Contributors</h2>
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {members.map((m) => (
              <div key={m.name} className="rounded-xl border border-[#204C40] bg-[#16382F] p-5">
                <div className="font-display text-lg font-semibold text-[#F4FBF8]">{m.name}</div>
                <p className="mt-1.5 text-xs text-[#B8D1C8] leading-relaxed">{m.role}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Applications & Future Scope */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-[#204C40] bg-[#102B24] p-7">
            <Layers className="h-5 w-5 text-[#69DDB2]" />
            <h2 className="mt-3 font-display text-xl font-semibold text-[#F4FBF8]">Practical Applications</h2>
            <ul className="mt-3 space-y-2 text-sm text-[#C6DDD5] list-disc pl-5">
              <li>CNC machining centers, lathes, and spindle monitoring in SME workshops.</li>
              <li>Rotary compressors, coolant pumps, and HVAC utility plants.</li>
              <li>University engineering laboratories and prototype test benches.</li>
            </ul>
          </div>

          <div className="rounded-2xl border border-[#204C40] bg-[#102B24] p-7">
            <Award className="h-5 w-5 text-[#69DDB2]" />
            <h2 className="mt-3 font-display text-xl font-semibold text-[#F4FBF8]">Future Scope</h2>
            <ul className="mt-3 space-y-2 text-sm text-[#C6DDD5] list-disc pl-5">
              <li>Direct MQTT / OPC-UA edge gateway connectors for live PLC telemetry.</li>
              <li>PostgreSQL + TimescaleDB scaling for multi-site factory deployments.</li>
              <li>Remaining Useful Life (RUL) time-to-failure regression models as labelled datasets mature.</li>
            </ul>
          </div>
        </section>
      </main>
    </div>
  );
}
