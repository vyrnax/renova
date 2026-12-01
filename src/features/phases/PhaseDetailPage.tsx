import { useParams } from 'react-router-dom';
import { PhaseChrome, useTab } from '@/components/PhaseTabs';
import PlanTab from './PlanTab';
import DrawingsTab from './DrawingsTab';
import ItemsTab from '@/features/items/ItemsTab';

/** 阶段详情外壳：方案 / 图纸 / 明细 三 Tab */
export default function PhaseDetailPage() {
  const { pid = '', phId = '' } = useParams();
  const tab = useTab();
  return (
    <div>
      <PhaseChrome pid={pid} phId={phId} tab={tab} />
      {tab === 'plan' && <PlanTab pid={pid} phId={phId} />}
      {tab === 'drawings' && <DrawingsTab pid={pid} phId={phId} />}
      {tab === 'items' && <ItemsTab pid={pid} phId={phId} />}
    </div>
  );
}