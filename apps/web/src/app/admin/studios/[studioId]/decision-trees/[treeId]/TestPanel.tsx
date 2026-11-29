'use client';

// Try a customer message against the tree. The matched path also lights up on the canvas (the editor does that from the result).
// Nothing is sent to anyone.
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Menu } from '@/components/ui/Menu';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { LEAD_STATUSES, LEAD_STATUS_LABELS, type DecisionTree, type NodeAction, type SimulateResult } from '@/lib/types';
import { blockItems } from './blocks';
import { ACTION_LABELS, findEntry, pathLabels, statusLabel } from './logic';
import { FieldName, PanelShell } from './PanelShell';

export interface TestState { message: string; stage: string; result: SimulateResult | null }

const Line = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div><p className="text-[13px] text-site-ink/60">{title}</p><div className="mt-0.5 text-[14px] leading-5 text-site-ink2">{children}</div></div>
);

export function TestPanel({ tree, sheet, state, running, onChange, onRun, onClose, onAddCatchAll }: {
  tree: DecisionTree; sheet: boolean; state: TestState; running: boolean;
  onChange: (change: Partial<TestState>) => void; onRun: () => void; onClose: () => void;
  /** "Add an 'Anything else' step": the chosen action, for a new first step. */
  onAddCatchAll: (action: NodeAction) => void;
}) {
  const { message, stage, result } = state;
  const path = result?.matched ? pathLabels(result, tree.nodes) : [];
  const name = result?.nodeLabel || (result?.nodeId ? findEntry(tree.nodes, result.nodeId)?.node.label : '') || 'A step';
  return (
    <PanelShell sheet={sheet} title="Test a message" onClose={onClose} footer={<p className="w-full text-[13px] text-site-ink/55">Tests never message anyone.</p>}>
      <div className="space-y-3.5">
        <Field label={<FieldName>Customer message</FieldName>}>
          {(id) => (
            <Textarea id={id} rows={2} className="min-h-0 resize-y text-[14px]" placeholder="e.g. Do you have a table for 6 on Saturday?" value={message}
              onChange={(e) => onChange({ message: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onRun(); } }} />
          )}
        </Field>
        <Field label={<FieldName>As a lead at stage</FieldName>}>
          {(id) => (
            <Select id={id} fieldSize="dense" className="text-[14px]" value={stage} onChange={(e) => onChange({ stage: e.target.value })}>
              <option value="">Any stage</option>
              {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>)}
            </Select>
          )}
        </Field>
        <Button className="w-full" disabled={!message.trim() || running} onClick={onRun} leftIcon={<Play className="h-4 w-4" />}>{running ? 'Testing…' : 'Run test'}</Button>

        <div aria-live="polite">
          {result && (result.matched ? (
            <div className="space-y-3 border-t border-site-ink/[0.07] pt-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-[22px] shrink-0 items-center rounded-full bg-site-mint px-2.5 text-[13px] font-medium text-site-ink2">Matched</span>
                <h3 className="min-w-0 truncate font-display text-[22px] font-normal text-site-ink2">{name}</h3>
              </div>
              {path.length > 0 && <p className="text-[13px] leading-[18px] text-site-ink/60">Path: {['Start', ...path].join(' → ')}</p>}
              {result.action && <Line title="What happens">{ACTION_LABELS[result.action] ?? result.action}</Line>}
              {result.reply && <Line title="Reply"><p className="mt-1 whitespace-pre-wrap break-words rounded-[14px] bg-site-mint/50 px-3.5 py-2">{result.reply}</p></Line>}
              {result.targetStatus && <p className="text-[14px] text-site-ink2">Moves the lead to {statusLabel(result.targetStatus)}</p>}
            </div>
          ) : (
            <div className="space-y-1.5 border-t border-site-ink/[0.07] pt-4">
              <p className="text-[14px] font-medium text-site-ink2">Nothing matched this message.</p>
              <p className="text-[13px] leading-[18px] text-site-ink/60">
                <Menu
                  label="Add an ‘Anything else’ step" heading="Add a step" align="start" items={blockItems(onAddCatchAll)}
                  trigger={<button type="button" className="rounded font-medium text-site-ink2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-site-ink/40">Add an ‘Anything else’ step</button>}
                />{' '}
                to catch messages like this.
              </p>
            </div>
          ))}
        </div>
      </div>
    </PanelShell>
  );
}
