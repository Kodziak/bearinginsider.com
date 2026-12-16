'use client';

import {
  Background,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useReactFlow,
  ReactFlowProvider,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import { Maximize2, Minus, Plus, X } from 'lucide-react';
import { createContext, useContext, useEffect, useState } from 'react';
import { BOX_H, BOX_W, patchBox } from '@/lib/strategy/edit';
import { pct } from '@/lib/format';
import { AmountEditor } from './amount-editor';
import { BoxBody, NextStep } from './box-card';
import { ICON_BUTTON } from './fields';
import { change } from './store';
import { units } from './text';
import { nameOf, type Plan } from './use-plan';

const PlanContext = createContext<Plan | null>(null);
const usePlanHere = () => useContext(PlanContext)!;

type BoxNode = Node<Record<string, never>, 'box'>;
type FlowEdge = Edge<Record<string, never>, 'flow'>;

/** A grab area of 44px around a 12px dot. */
const HANDLE =
  '!size-11 !min-h-0 !min-w-0 !rounded-full !border-0 !bg-transparent after:absolute after:inset-4 after:rounded-full after:border after:border-surface after:bg-series after:content-[""] after:transition-transform after:duration-150 hover:after:scale-150';

function BoxView({ id, selected }: NodeProps<BoxNode>) {
  const p = usePlanHere();
  const box = p.s.boxes.find((b) => b.id === id);
  if (!box) return null;
  const draft = !p.r.boxes.get(id)?.counted;
  return (
    <div
      className={`relative flex h-full w-full flex-col rounded-2xl border bg-surface p-3 transition-[border-color] duration-150 ${
        selected ? 'border-ink' : draft ? 'border-dashed border-s3' : 'border-rule hover:border-s3'
      }`}
    >
      <BoxBody p={p} box={box} />
      <NextStep p={p} id={id} className="nodrag nopan mt-auto self-start pt-0.5" />
      {box.kind === 'start' ? null : (
        <Handle type="target" position={Position.Left} className={HANDLE} />
      )}
      {box.kind === 'hold' || box.kind === 'loop' ? null : (
        <Handle type="source" position={Position.Right} className={HANDLE} />
      )}
    </div>
  );
}

function FlowView(e: EdgeProps<FlowEdge>) {
  const p = usePlanHere();
  // The grab areas are wider than their dots: draw from dot to dot, not between the areas.
  const [path, x, y] = getBezierPath({ ...e, sourceX: e.sourceX - 16, targetX: e.targetX + 15 });
  const arrow = p.s.arrows.find((a) => a.id === e.id);
  const st = p.r.arrows.get(e.id);
  if (!arrow) return null;
  const share =
    arrow.mode === 'pct'
      ? pct(arrow.value, Number.isInteger(Math.round(arrow.value * 1e4) / 100) ? 0 : 1)
      : null;
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={e.markerEnd}
        interactionWidth={28}
        style={st?.pledge ? { strokeDasharray: '5 5' } : undefined}
      />
      <EdgeLabelRenderer>
        <div
          className="nodrag nopan pointer-events-auto absolute"
          style={{
            transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
            zIndex: e.selected ? 20 : 5,
          }}
        >
          {e.selected ? (
            <div className="flex w-[290px] items-center gap-1 rounded-full border border-ink bg-surface p-1 shadow-[0_8px_24px_rgba(20,21,23,0.12)]">
              <div className="min-w-0 flex-1">
                <AmountEditor p={p} arrow={arrow} autoFocus />
              </div>
              <button
                type="button"
                aria-label="Remove arrow"
                onClick={() => p.removeAll([arrow.id])}
                className={ICON_BUTTON}
              >
                <X size={16} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label={`Change how much goes from ${nameOf(p, arrow.from)} to ${nameOf(p, arrow.to)}`}
              onClick={() => p.select({ type: 'arrow', id: arrow.id })}
              className="relative rounded-xl border border-rule bg-surface px-2 py-1 text-center text-[12px] whitespace-nowrap text-ink tabular-nums transition-[border-color] duration-150 after:absolute after:-inset-2.5 after:content-[''] hover:border-s3"
            >
              {share ? <span className="block leading-tight">{share}</span> : null}
              <span className={share ? 'block leading-tight text-muted' : ''}>
                {units(st?.units ?? 0)} {st?.token?.symbol}
              </span>
            </button>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  );
}

const nodeTypes = { box: BoxView };
const edgeTypes = { flow: FlowView };
const FIT = { padding: 28, maxZoom: 1, minZoom: 0.3 };

export default function Board({ p }: { p: Plan }) {
  return (
    <PlanContext value={p}>
      <ReactFlowProvider>
        <Canvas p={p} />
      </ReactFlowProvider>
    </PlanContext>
  );
}

function Canvas({ p }: { p: Plan }) {
  const flow = useReactFlow<BoxNode, FlowEdge>();
  // The library owns positions while a box is dragged; the strategy gets them when it is let go.
  const build = (had: BoxNode[]): BoxNode[] => {
    const old = new Map(had.map((n) => [n.id, n]));
    return p.s.boxes.map((b) => ({
      ...old.get(b.id),
      id: b.id,
      type: 'box',
      position: { x: b.x, y: b.y },
      width: BOX_W,
      height: BOX_H,
      data: {},
      selected: p.sel?.type === 'box' && p.sel.id === b.id,
      ariaLabel: nameOf(p, b.id),
    }));
  };
  // A box added beside another, or a tidied board, can lie outside the view: show everything.
  useEffect(() => {
    if (!p.fit) return;
    const t = requestAnimationFrame(() => void flow.fitView({ ...FIT, duration: 200 }));
    return () => cancelAnimationFrame(t);
  }, [p.fit, flow]);
  const [from, setFrom] = useState({ boxes: p.s.boxes, sel: p.sel });
  const [nodes, setNodes] = useState<BoxNode[]>(() => build([]));
  if (from.boxes !== p.s.boxes || from.sel !== p.sel) {
    setFrom({ boxes: p.s.boxes, sel: p.sel });
    setNodes(build(nodes));
  }
  const edges: FlowEdge[] = p.s.arrows.map((a) => ({
    id: a.id,
    type: 'flow',
    source: a.from,
    target: a.to,
    data: {},
    selected: p.sel?.type === 'arrow' && p.sel.id === a.id,
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
  }));

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      forceColorMode="light"
      // Labels sit over the lines they belong to, or the line takes their clicks (a chosen box lifts its lines to 1000).
      className="[&_.react-flow\_\_edgelabel-renderer]:z-[1002]"
      style={
        {
          '--xy-edge-stroke': 'var(--color-series)',
          '--xy-edge-stroke-selected': 'var(--color-ink)',
          '--xy-connectionline-stroke': 'var(--color-ink)',
          '--xy-background-color': 'var(--color-wash)',
          '--xy-background-pattern-color': 'var(--color-s3)',
        } as React.CSSProperties
      }
      fitView
      fitViewOptions={FIT}
      minZoom={0.3}
      maxZoom={1.5}
      // The page scrolls with the wheel as everywhere else; a pinch or the buttons zoom.
      zoomOnScroll={false}
      preventScrolling={false}
      zoomOnDoubleClick={false}
      nodeDragThreshold={4}
      connectionRadius={48}
      deleteKeyCode={['Backspace', 'Delete']}
      selectionKeyCode={null}
      multiSelectionKeyCode={null}
      onBeforeDelete={async ({ nodes: ns, edges: es }) => {
        p.removeAll([...ns, ...es].map((x) => x.id));
        return false;
      }}
      onNodesChange={(changes) => {
        setNodes((n) => changes.applyTo(n));
        const moved = changes
          .getByType('position')
          .flatMap((c) => (c.position && !c.dragging ? [{ id: c.id, ...c.position }] : []));
        const real = moved.filter((m) => {
          const b = p.s.boxes.find((x) => x.id === m.id);
          return b && (Math.abs(b.x - m.x) > 0.5 || Math.abs(b.y - m.y) > 0.5);
        });
        if (real.length)
          change(
            (s) => real.reduce((x, m) => patchBox(x, m.id, { x: m.x, y: m.y }), s),
            `move:${real.map((m) => m.id).join()}`,
          );
        const picked = changes.getByType('select').find((c) => c.selected);
        if (picked && p.sel?.id !== picked.id) p.select({ type: 'box', id: picked.id });
      }}
      onEdgesChange={(changes) => {
        const picked = changes.getByType('select').find((c) => c.selected);
        if (picked && p.sel?.id !== picked.id) p.select({ type: 'arrow', id: picked.id });
      }}
      onPaneClick={() => p.select(null)}
      onConnect={(c) => p.connect(c.source, c.target)}
      onConnectEnd={(event, c) => {
        // Let go over empty board: ask where the money goes, and put the box there.
        if (c.toNode || !c.fromNode || c.fromHandle?.type !== 'source') return;
        const id = c.fromNode.id;
        const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
        // Let go anywhere on a box, not only on its dot: the two are joined.
        const over = pt
          ? document.elementFromPoint(pt.clientX, pt.clientY)?.closest('.react-flow__node')
          : null;
        const onto = over?.getAttribute('data-id');
        if (onto) {
          if (onto !== id) p.connect(id, onto);
          return;
        }
        const st = p.r.boxes.get(id);
        if (!st?.token || !st.counted) {
          p.say({ text: 'No money reaches that box yet, so there is nothing to place.' });
          return;
        }
        const at = pt ? flow.screenToFlowPosition({ x: pt.clientX, y: pt.clientY }) : null;
        p.setPlacing({
          from: id,
          at: at && { x: Math.round(at.x), y: Math.round(at.y - BOX_H / 2) },
        });
      }}
    >
      <Background gap={24} size={1} />
      <div className="absolute bottom-3 left-3 z-10 flex rounded-full border border-rule bg-surface p-0.5">
        <button
          type="button"
          aria-label="Zoom out"
          onClick={() => void flow.zoomOut({ duration: 150 })}
          className={ICON_BUTTON}
        >
          <Minus size={16} />
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          onClick={() => void flow.zoomIn({ duration: 150 })}
          className={ICON_BUTTON}
        >
          <Plus size={16} />
        </button>
        <button
          type="button"
          aria-label="Show every box"
          onClick={() => void flow.fitView({ ...FIT, duration: 200 })}
          className={ICON_BUTTON}
        >
          <Maximize2 size={15} />
        </button>
      </div>
    </ReactFlow>
  );
}
