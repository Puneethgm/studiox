'use client';

// The canvas: React Flow with the tree's saved positions. Steps can be dragged; links can't be drawn (a step's parent is set in its
// menu). The view refits when the canvas changes width (a panel opening), until the person has panned or zoomed themselves.
import '@xyflow/react/dist/style.css';
import './tree-canvas.css';
import {
  Background, BackgroundVariant, MarkerType, MiniMap, Panel, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow, type Edge,
} from '@xyflow/react';
import { Maximize, Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Tooltip } from '@/components/ui/Tooltip';
import type { DecisionTree } from '@/lib/types';
import { NODE_HEIGHT, NODE_WIDTH, flatten, missingPositions, moveTargets, positionsOf, siblingsOf, startPosition, startWho } from './logic';
import { StartNode, StepNode, type CanvasActions, type StartFlowNode, type StepFlowNode } from './nodes';

const NODE_TYPES = { step: StepNode, start: StartNode };
const START = '__start__';
// The view the canvas sets on its own never shrinks the cards past reading size: a wide tree runs off the sides instead, to pan to.
// (0.68 keeps four steps side by side whole on a 1024px screen.)
const FIT = { padding: 0.02, maxZoom: 1, minZoom: 0.68 };
// "Fit the tree" shows all of it, however small.
const FIT_ALL = { padding: 0.08, maxZoom: 1 };

interface Props {
  tree: DecisionTree;
  selectedId: string | null;
  /** A test's matched path (step ids); empty when nothing is being shown. */
  lit: Set<string>;
  matchedId: string | null;
  /** Bring this step into view; a new `key` asks again. */
  focus: { id: string; key: number } | null;
  /** A new number refits the whole tree (after Tidy up). */
  fitKey: number;
  actions: CanvasActions;
  tidying: boolean;
  onTidy: () => void;
  onDrop: (id: string, x: number, y: number) => void;
  onPaneClick: () => void;
}

type FlowNode = StepFlowNode | StartFlowNode;

function Flow({ tree, selectedId, lit, matchedId, focus, fitKey, actions, tidying, onTidy, onDrop, onPaneClick }: Props) {
  const rf = useReactFlow<FlowNode>();
  const box = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  const { nodes, edges } = useMemo(() => {
    const all = flatten(tree.nodes);
    // Steps with no saved position yet are placed for this drawing too, while the editor saves them.
    const at = new Map([...positionsOf(tree.nodes), ...missingPositions(tree.nodes)]);
    const roots = siblingsOf(tree.nodes, null);
    const showing = lit.size > 0;
    const start: StartFlowNode = {
      id: START, type: 'start', draggable: false, selectable: false, data: { who: startWho(tree.targetStatuses), lit: showing, actions },
      position: startPosition(roots, (n) => at.get(n.id) ?? { x: 0, y: 0 }),
    };
    const steps: StepFlowNode[] = all.map(({ node, parentId }) => {
      const sibs = siblingsOf(tree.nodes, parentId);
      return {
        id: node.id, type: 'step', position: at.get(node.id) ?? { x: 0, y: 0 },
        className: node.id === selectedId ? 'is-open' : undefined,
        data: {
          node, actions, selected: node.id === selectedId, lit: lit.has(node.id), dim: showing && !lit.has(node.id), matched: node.id === matchedId,
          first: sibs[0]?.id === node.id, last: sibs[sibs.length - 1]?.id === node.id, canMoveUnder: moveTargets(tree.nodes ?? [], node.id).length > 0,
        },
      };
    });
    const links: Edge[] = all.map(({ node, parentId }) => {
      const on = lit.has(node.id) && (parentId === null || lit.has(parentId));
      return {
        id: `${parentId ?? START}-${node.id}`, source: parentId ?? START, target: node.id, type: 'smoothstep', pathOptions: { borderRadius: 10 },
        className: on ? 'is-lit' : showing ? 'is-dim' : undefined, zIndex: on ? 1 : 0, focusable: false,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: on ? 'var(--tree-lit)' : 'var(--tree-edge)' },
      } as Edge;
    });
    return { nodes: [start, ...steps] as FlowNode[], edges: links };
  }, [tree, selectedId, lit, matchedId, actions]);

  const [drawn, setDrawn, onNodesChange] = useNodesState<FlowNode>(nodes);
  useEffect(() => {
    // Keep what React Flow has measured, so a redraw doesn't blink.
    setDrawn((old) => { const seen = new Map(old.map((n) => [n.id, n])); return nodes.map((n) => ({ ...seen.get(n.id), ...n }) as FlowNode); });
  }, [nodes, setDrawn]);

  // The canvas changing size (a panel opening or closing) refits the tree, unless the person has set the view themselves.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = el.clientWidth, height = el.clientHeight, frame = 0;
    const seen = new ResizeObserver(() => {
      if (el.clientWidth === width && el.clientHeight === height) return;
      const dx = el.clientWidth - width;
      width = el.clientWidth; height = el.clientHeight;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!moved.current) void rf.fitView(FIT);
        else { const v = rf.getViewport(); void rf.setViewport({ ...v, x: v.x + dx / 2 }); }
      });
    });
    seen.observe(el);
    return () => { seen.disconnect(); cancelAnimationFrame(frame); };
  }, [rf]);

  useEffect(() => {
    if (fitKey === 0) return;
    moved.current = false;
    const t = setTimeout(() => void rf.fitView({ ...FIT, duration: 300 }), 60);
    return () => clearTimeout(t);
  }, [fitKey, rf]);

  useEffect(() => {
    if (!focus) return;
    // After the panel has taken its width and the card is drawn.
    const t = setTimeout(() => {
      const n = rf.getNode(focus.id), el = box.current;
      if (!n || !el) return;
      const { x, y, zoom } = rf.getViewport();
      const left = n.position.x * zoom + x, top = n.position.y * zoom + y;
      const inView = left >= 0 && top >= 0 && left + NODE_WIDTH * zoom <= el.clientWidth && top + NODE_HEIGHT * zoom <= el.clientHeight;
      if (!inView) void rf.setCenter(n.position.x + NODE_WIDTH / 2, n.position.y + NODE_HEIGHT / 2, { zoom, duration: 300 });
    }, 120);
    return () => clearTimeout(t);
  }, [focus, rf]);

  return (
    <div ref={box} className="tree-canvas h-full w-full">
      <ReactFlow<FlowNode>
        nodes={drawn} edges={edges} nodeTypes={NODE_TYPES} onNodesChange={onNodesChange}
        onNodeClick={(_, n) => { if (n.type === 'step') actions.open(n.id); }}
        onNodeDragStop={(_, n) => { if (n.type === 'step') onDrop(n.id, Math.round(n.position.x), Math.round(n.position.y)); }}
        onPaneClick={onPaneClick}
        onMoveStart={(e) => { if (e) moved.current = true; }}
        nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false} nodeDragThreshold={4}
        fitView fitViewOptions={FIT} minZoom={0.2} maxZoom={1.5} proOptions={{ hideAttribution: true }} deleteKeyCode={null}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1.5} color="var(--tree-dot)" />
        <Panel position="bottom-left" className="!m-3 flex items-center gap-2">
          <div className="flex items-center rounded-[10px] border border-[var(--border-default)] bg-white p-0.5 shadow-sm">
            <Tooltip label="Zoom in"><span className="inline-flex"><IconButton label="Zoom in" title={undefined} onClick={() => { moved.current = true; void rf.zoomIn({ duration: 150 }); }}><Plus /></IconButton></span></Tooltip>
            <Tooltip label="Zoom out"><span className="inline-flex"><IconButton label="Zoom out" title={undefined} onClick={() => { moved.current = true; void rf.zoomOut({ duration: 150 }); }}><Minus /></IconButton></span></Tooltip>
            <Tooltip label="Fit the tree"><span className="inline-flex"><IconButton label="Fit the tree" title={undefined} onClick={() => { moved.current = true; void rf.fitView({ ...FIT_ALL, duration: 200 }); }}><Maximize /></IconButton></span></Tooltip>
          </div>
          <Button variant="secondary" size="sm" disabled={tidying} onClick={onTidy}>{tidying ? 'Tidying…' : 'Tidy up'}</Button>
        </Panel>
        {/* A picture of the whole tree, nothing to click: it can't get in the way of a card's buttons. Left off small screens. */}
        <MiniMap
          position="bottom-right" pannable={false} zoomable={false} ariaLabel="Overview of the tree" className="!m-3 max-sm:!hidden" style={{ pointerEvents: 'none', width: 160, height: 100 }}
          maskColor="transparent" nodeColor="var(--tree-mini)" nodeStrokeColor={(n) => (n.className === 'is-open' ? 'var(--tree-lit)' : 'transparent')} nodeBorderRadius={10} nodeClassName={(n) => (n.className === 'is-open' ? 'is-selected' : '')}
        />
      </ReactFlow>
    </div>
  );
}

export function TreeCanvas(props: Props) {
  return <ReactFlowProvider><Flow {...props} /></ReactFlowProvider>;
}
