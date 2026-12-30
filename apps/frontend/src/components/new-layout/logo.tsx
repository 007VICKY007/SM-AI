'use client';

export const Logo = () => {
  return (
    <div
      title="SMCC-AI"
      className="mt-[8px] w-[52px] h-[52px] min-w-[52px] min-h-[52px] rounded-[14px] flex flex-col items-center justify-center select-none shadow-lg"
      style={{
        background: 'linear-gradient(135deg, #6d28d9 0%, #9333ea 55%, #ec4899 100%)',
        border: '1px solid rgba(255,255,255,0.18)',
      }}
    >
      <span className="text-[11px] font-extrabold tracking-tight text-white leading-none">
        SMCC
      </span>
      <span className="text-[10px] font-bold tracking-widest text-purple-100 leading-none mt-[2px]">
        AI
      </span>
    </div>
  );
};
