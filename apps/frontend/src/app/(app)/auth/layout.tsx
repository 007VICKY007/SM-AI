export const dynamic = 'force-dynamic';
import { ReactNode } from 'react';
import loadDynamic from 'next/dynamic';
import { MantineWrapper } from '@gitroom/react/helpers/mantine.wrapper';
import { Toaster } from '@gitroom/react/toaster/toaster';

const ReturnUrlComponent = loadDynamic(() => import('./return.url.component'));

export default async function AuthLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <MantineWrapper>
      <Toaster />
      <div className="bg-[#F8FAFC] flex flex-1 p-4 md:p-6 gap-6 min-h-screen w-screen text-[#0F172A]">
        <ReturnUrlComponent />
        <div className="flex flex-col py-10 px-6 flex-1 lg:w-[540px] lg:flex-none rounded-2xl bg-white border border-slate-200 shadow-sm justify-center">
          <div className="w-full max-w-[420px] mx-auto flex flex-col gap-6">
            <div className="flex items-center gap-3">
              <div
                className="w-11 h-11 rounded-xl flex flex-col items-center justify-center shadow-sm"
                style={{ background: 'linear-gradient(135deg, #1d4ed8, #2563eb, #0284c7)' }}
              >
                <span className="text-[10px] font-extrabold text-white leading-none">SMCC</span>
                <span className="text-[9px] font-bold text-blue-100 leading-none mt-0.5">AI</span>
              </div>
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">SMCC-AI</div>
                <div className="text-xs text-slate-500">Social Media Control Center</div>
              </div>
            </div>
            <div className="flex text-slate-900">{children}</div>
          </div>
        </div>

        <div className="flex-1 hidden lg:flex flex-col justify-center items-center px-10">
          <div className="max-w-lg w-full flex flex-col gap-6">
            <span className="inline-flex items-center gap-2 self-start px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-xs font-semibold">
              Enterprise Social Automation Platform
            </span>
            <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 leading-tight">
              Manage every social channel, AI campaign &amp; approval in one place.
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Role-based publishing control with Claude AI MCP drafting, human-in-the-loop approvals,
              bulk CSV &amp; media scheduling, and live n8n workflow monitoring.
            </p>
            <div className="grid grid-cols-2 gap-3 pt-2">
              {[
                { title: 'Role-Based Access', desc: 'Dedicated Owner, Admin & User workspaces' },
                { title: 'Bulk Studio', desc: 'CSV/Excel & multi-page scheduling' },
                { title: 'Claude AI + MCP', desc: 'Drafts & campaigns with human approval' },
                { title: 'Live Automation', desc: 'Meta Login for Business & n8n tracking' },
              ].map((item) => (
                <div key={item.title} className="rounded-xl bg-white border border-slate-200 p-4 shadow-2xs">
                  <div className="text-xs font-bold text-slate-900">{item.title}</div>
                  <div className="text-xs text-slate-500 mt-1">{item.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </MantineWrapper>
  );
}
