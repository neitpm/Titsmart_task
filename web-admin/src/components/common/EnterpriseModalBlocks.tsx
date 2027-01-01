import React from 'react';
import { useUIStore } from '../../services/uiStore';

export const StatusTransitionPill: React.FC<{
  fromLabel: string;
  toLabel?: string;
  tone?: 'emerald' | 'blue' | 'amber' | 'rose';
}> = ({ fromLabel, toLabel, tone = 'emerald' }) => {
  const toCls =
    tone === 'emerald'
      ? 'text-emerald-700'
      : tone === 'amber'
        ? 'text-amber-700'
        : tone === 'rose'
          ? 'text-rose-700'
          : 'text-blue-700';

  return (
    <div className="inline-flex items-center gap-1.5 text-[11px] font-bold">
      <span className="text-slate-600">
        {fromLabel}
      </span>
      {toLabel && (
        <>
          <span className="text-slate-400">→</span>
          <span className={toCls}>{toLabel}</span>
        </>
      )}
    </div>
  );
};

export const BeforeAfterDiffCard: React.FC<{
  title?: string;
  beforeLabel: string;
  beforeValue: string;
  beforeSub?: string;
  afterLabel: string;
  afterValue: string;
  afterSub?: string;
  tone?: 'emerald' | 'blue' | 'amber';
}> = ({
  title = 'Tóm tắt Trước / Sau (Diff Summary)',
  beforeLabel,
  beforeValue,
  beforeSub,
  afterLabel,
  afterValue,
  afterSub,
  tone = 'emerald',
}) => {
  const isOpsErp = useUIStore((s) => s.appThemeMode) === 'ops_erp';
  const afterCardCls =
    tone === 'emerald'
      ? isOpsErp
        ? 'bg-[#DCFCE7]/50 border-[#15803D]/30'
        : 'bg-emerald-50/70 border-emerald-200'
      : tone === 'amber'
        ? 'bg-amber-50/70 border-amber-200'
        : isOpsErp
          ? 'bg-[#F3F4F6] border-[#D4D4D8]'
          : 'bg-blue-50/70 border-blue-200';

  return (
    <div className={`border ${isOpsErp ? 'border-[#D4D4D8]' : 'border-slate-200'} rounded-xl bg-white p-3 space-y-2 min-w-0 overflow-hidden`}>
      <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{title}</div>
      <div className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-center">
        <div className="sm:col-span-5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="text-[11px] text-slate-500">{beforeLabel}</div>
          <div className="text-base font-extrabold text-slate-800 font-sans tabular-nums mt-0.5">
            {beforeValue}
          </div>
          {beforeSub && <div className="text-[11px] text-slate-500 mt-0.5">{beforeSub}</div>}
        </div>
        <div className="sm:col-span-1 flex items-center justify-center text-slate-400 font-bold text-sm">
          →
        </div>
        <div className={`sm:col-span-5 rounded-lg border p-2.5 ${afterCardCls}`}>
          <div className="text-[11px] text-slate-600 font-medium">{afterLabel}</div>
          <div className="text-base font-extrabold text-slate-900 font-sans tabular-nums mt-0.5">
            {afterValue}
          </div>
          {afterSub && <div className="text-[11px] text-slate-600 mt-0.5">{afterSub}</div>}
        </div>
      </div>
    </div>
  );
};

export interface WorkflowStepNode {
  label: string;
  actor?: string;
  state: 'done' | 'current' | 'pending';
}

export const ApprovalWorkflowStepper: React.FC<{
  title?: string;
  steps: WorkflowStepNode[];
}> = ({ title = 'Luồng phê duyệt (Approval Workflow)', steps }) => {
  return (
    <div className="border border-slate-200 rounded-xl bg-white p-3 space-y-2.5 min-w-0 overflow-hidden">
      <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{title}</div>
      <div className="flex flex-wrap items-center gap-2 pb-1">
        {steps.map((step, idx) => (
          <React.Fragment key={step.label + idx}>
            <div className="flex items-center gap-2 shrink-0">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-bold border ${
                  step.state === 'done'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    : step.state === 'current'
                      ? 'bg-blue-50 text-blue-700 border-blue-300'
                      : 'bg-slate-50 text-slate-400 border-slate-200'
                }`}
              >
                <span className="material-symbols-outlined text-[14px]">
                  {step.state === 'done' ? 'check' : step.state === 'current' ? 'hourglass_top' : 'circle'}
                </span>
              </div>
              <div className="min-w-0">
                <div
                  className={`text-[11px] font-semibold whitespace-nowrap ${
                    step.state === 'pending' ? 'text-slate-400' : 'text-slate-800'
                  }`}
                >
                  {step.label}
                </div>
                {step.actor && (
                  <div className="text-[11px] text-slate-500 truncate max-w-[110px]">{step.actor}</div>
                )}
              </div>
            </div>
            {idx < steps.length - 1 && (
              <div className={`h-0.5 w-6 shrink-0 ${step.state === 'done' ? 'bg-emerald-300' : 'bg-slate-200'}`} />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};
