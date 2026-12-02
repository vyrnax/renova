import { useState } from 'react';
import { SPACE_OPTIONS } from '@/lib/dict';
import { cn } from '@/lib/utils';

/**
 * 空间输入：常用房间做成一键胶囊 + 允许自由填写。
 * 装修现场沟通天然按房间说，但每家户型不同，所以不做死下拉。
 */
export function SpaceInput({ value, onChange, compact }: {
  value: string;
  onChange: (v: string) => void;
  /** 紧凑模式：只留胶囊（抽屉内一行放不下时） */
  compact?: boolean;
}) {
  const [custom, setCustom] = useState(!!value && !SPACE_OPTIONS.includes(value as never));

  return (
    <div className="space-y-1.5">
      {!compact && (
        <span className="text-xs font-medium text-stone-500">使用空间（选填）</span>
      )}
      <div className="flex flex-wrap gap-1">
        {SPACE_OPTIONS.slice(0, 10).map((s) => (
          <button key={s} type="button"
            className={cn('rounded-full px-2.5 py-1 text-xs',
              value === s ? 'bg-stone-900 font-medium text-white' : 'bg-stone-100 text-stone-500 hover:bg-stone-200')}
            onClick={() => { setCustom(false); onChange(value === s ? '' : s); }}>
            {s}
          </button>
        ))}
        <button type="button"
          className={cn('rounded-full px-2.5 py-1 text-xs',
            custom ? 'bg-stone-900 font-medium text-white' : 'bg-stone-100 text-stone-500 hover:bg-stone-200')}
          onClick={() => setCustom(true)}>
          自定义
        </button>
      </div>
      {custom && (
        <input autoFocus value={value} placeholder="如：阳台 / 玄关"
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-lg border border-stone-300 px-3 py-1.5 text-sm outline-none focus:border-primary-500" />
      )}
    </div>
  );
}