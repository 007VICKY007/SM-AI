'use client';

export const Logo = () => {
  return (
    <div
      title="SMCC-AI"
      className="mt-[8px] w-[52px] h-[52px] min-w-[52px] min-h-[52px] rounded-[14px] flex flex-col items-center justify-center select-none shadow-md"
      style={{
        background: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 55%, #0284c7 100%)',
        border: '1px solid rgba(37,99,235,0.25)',
      }}
    >
      <span className="text-[11px] font-extrabold tracking-tight text-white leading-none">
        SMCC
      </span>
      <span className="text-[10px] font-bold tracking-widest text-blue-100 leading-none mt-[2px]">
        AI
      </span>
    </div>
  );
};
