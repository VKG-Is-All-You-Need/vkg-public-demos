import { VKG_FLYWHEEL_NODES, VKG_FLYWHEEL_STAGE_ORDER } from 'vkg-3d-layers/vkgTour';
import type { VkgFlywheelStage } from 'vkg-3d-layers/vkgTypes';

interface Props {
  stage: VkgFlywheelStage | null;
  completedLoops: number;
  blocked?: boolean;
  onSelectStage?: (stage: VkgFlywheelStage) => void;
}

/**
 * 原生 5 环「数据飞轮 · 业务闭环」玻璃浮卡薄绑定（同步 `vkg-3d-layers @ c337279` README 标准实现）。
 * 停靠在 `.stage` 左下角，导览 `.is-touring` 期间自动保持清晰可见并随业务闭环实时点亮转动。
 */
export function VkgFlywheelCard({ stage, completedLoops, blocked, onSelectStage }: Props) {
  const activeIdx = stage ? VKG_FLYWHEEL_STAGE_ORDER.indexOf(stage) : -1;
  const activeNode = VKG_FLYWHEEL_NODES.find((n) => n.id === stage);

  return (
    <aside className="vkg-flywheel" aria-label="数据飞轮与业务闭环">
      <div className="vkg-flywheel-head">
        <span className="vkg-flywheel-title">数据飞轮 · 业务闭环</span>
        <span className="vkg-flywheel-loops">已完成 {completedLoops} 轮</span>
      </div>
      <svg className="vkg-flywheel-svg" viewBox="-22 -8 244 202">
        <circle className="vkg-flywheel-track" cx={100} cy={92} r={62} />
        <circle className="vkg-flywheel-track-flow" cx={100} cy={92} r={62} />
        <text className="vkg-flywheel-center" x={100} y={95}>
          {stage ? `STEP ${activeIdx + 1}/5` : 'VKG LOOP'}
        </text>
        {VKG_FLYWHEEL_NODES.map((node) => {
          const rad = (node.angleDeg * Math.PI) / 180;
          const x = 100 + 62 * Math.cos(rad);
          const y = 92 + 62 * Math.sin(rad);
          const stateCls =
            node.id === stage
              ? blocked && node.id === 'guard'
                ? 'is-blocked'
                : 'is-active'
              : activeIdx > node.index - 1 || completedLoops > 0
                ? 'is-done'
                : '';
          return (
            <g
              key={node.id}
              className={`vkg-flywheel-node ${stateCls}`}
              onClick={() => onSelectStage?.(node.id)}
            >
              <circle cx={x} cy={y} r={13} />
              <text className="vkg-fw-idx" x={x} y={y}>
                {node.index}
              </text>
              <text className="vkg-fw-label" x={x} y={y < 92 ? y - 18 : y + 23}>
                {node.label}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="vkg-flywheel-caption">
        <b>{activeNode ? `${activeNode.index}. ${activeNode.label}` : '就绪'}</b>
        {activeNode ? activeNode.shortNote : '点击导览或飞轮节点查看 5 环闭环。'}
      </p>
    </aside>
  );
}
