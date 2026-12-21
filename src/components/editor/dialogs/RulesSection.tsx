"use client";

import { useState } from "react";
import { useDiagramStore } from "@/lib/diagram/store";
import { MATCH_KINDS, MAX_RULES, RULE_KINDS, describeRule, newRule, ruleReady } from "@/lib/diagram/features/rules";
import type { ArchitectureRule, RuleDetail, RuleMatch } from "@/lib/diagram/types";
import { toast } from "@/lib/editor/toast";

const SECTION_HEADING = "text-xs font-semibold uppercase tracking-wide text-zinc-500";
const FIELD =
  "h-8 w-full min-w-0 rounded-md border border-zinc-300 bg-white px-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-zinc-700 dark:bg-zinc-950";
const SMALL_BUTTON = "rounded-md px-2 py-1 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800";

/** Which components: the kind of match, then its value (a category, container name, layer or technology). */
function MatchPicker({ label, match, onChange }: { label: string; match: RuleMatch; onChange: (match: RuleMatch) => void }) {
  const legend = useDiagramStore((state) => state.diagram.legend);
  const layers = useDiagramStore((state) => state.diagram.layers);
  const containers = useDiagramStore((state) => {
    const names = new Set<string>();
    for (const section of state.diagram.sections) for (const node of section.nodes) if (node.type === "container" && node.data.label.trim()) names.add(node.data.label.trim());
    return [...names].sort().join("\n");
  });
  const listId = `rule-containers-${label.replace(/\W/g, "")}`;
  return (
    <fieldset className="grid grid-cols-2 gap-2">
      <legend className="mb-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">{label}</legend>
      <select
        aria-label={`${label}: which components`}
        className={FIELD}
        value={match.by}
        onChange={(event) => {
          const by = event.target.value as RuleMatch["by"];
          onChange(by === "any" ? { by } : { by, value: by === "category" ? legend[0]?.key ?? "" : by === "layer" ? layers?.[0]?.id ?? "" : "" });
        }}
      >
        {MATCH_KINDS.filter((kind) => kind.by !== "layer" || layers?.length).map((kind) => (
          <option key={kind.by} value={kind.by}>
            {kind.label}
          </option>
        ))}
      </select>
      {match.by === "category" && (
        <select aria-label={`${label}: category`} className={FIELD} value={match.value} onChange={(event) => onChange({ ...match, value: event.target.value })}>
          {legend.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.label}
            </option>
          ))}
        </select>
      )}
      {match.by === "layer" && (
        <select aria-label={`${label}: layer`} className={FIELD} value={match.value} onChange={(event) => onChange({ ...match, value: event.target.value })}>
          {layers?.map((layer) => (
            <option key={layer.id} value={layer.id}>
              {layer.name}
            </option>
          ))}
        </select>
      )}
      {(match.by === "container" || match.by === "technology") && (
        <>
          <input
            aria-label={`${label}: ${match.by === "container" ? "container name" : "technology words, separated by commas"}`}
            placeholder={match.by === "container" ? "Container name" : "e.g. PostgreSQL, MySQL"}
            className={FIELD}
            maxLength={80}
            list={match.by === "container" ? listId : undefined}
            value={match.value ?? ""}
            onChange={(event) => onChange({ ...match, value: event.target.value })}
          />
          {match.by === "container" && (
            <datalist id={listId}>
              {containers.split("\n").filter(Boolean).map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          )}
        </>
      )}
    </fieldset>
  );
}

function RuleForm({ rule, onChange }: { rule: ArchitectureRule; onChange: (rule: ArchitectureRule) => void }) {
  const fields = useDiagramStore((state) => state.diagram.fields);
  return (
    <div className="flex flex-col gap-3">
      {rule.kind === "forbid-connection" && (
        <>
          <MatchPicker label="From" match={rule.from} onChange={(from) => onChange({ ...rule, from })} />
          <MatchPicker label="Mustn't connect to" match={rule.to} onChange={(to) => onChange({ ...rule, to })} />
        </>
      )}
      {rule.kind !== "forbid-connection" && (
        <MatchPicker label={rule.kind === "allowed-protocols" ? "Connections of" : "Components"} match={rule.match} onChange={(match) => onChange({ ...rule, match })} />
      )}
      {rule.kind === "require-detail" && (
        <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          Must have
          <select className={FIELD} value={rule.detail} onChange={(event) => onChange({ ...rule, detail: event.target.value as RuleDetail })}>
            <option value="owner">An owner</option>
            <option value="technology">A technology</option>
            <option value="description">A description</option>
            <option value="link">A link</option>
            {fields?.map((field) => (
              <option key={field} value={`field:${field}`}>
                {field}
              </option>
            ))}
          </select>
        </label>
      )}
      {rule.kind === "allowed-protocols" && (
        <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          Allowed protocols, separated by commas
          <input
            className={FIELD}
            maxLength={400}
            defaultValue={rule.protocols.join(", ")}
            placeholder="HTTPS, mTLS, Kafka (TLS)"
            onChange={(event) => onChange({ ...rule, protocols: [...new Set(event.target.value.split(",").map((word) => word.trim()).filter(Boolean))].slice(0, 20) })}
          />
        </label>
      )}
      {rule.kind === "max-connections" && (
        <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
          At most this many connections each
          <input
            type="number"
            min={0}
            max={999}
            className={FIELD}
            value={rule.max}
            onChange={(event) => onChange({ ...rule, max: Math.max(0, Math.min(999, Math.round(Number(event.target.value) || 0))) })}
          />
        </label>
      )}
      <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
        Name (optional)
        <input className={FIELD} maxLength={80} placeholder="Said in your words, e.g. No direct database access" value={rule.name ?? ""} onChange={(event) => onChange({ ...rule, name: event.target.value || undefined })} />
      </label>
    </div>
  );
}

/**
 * The team's architecture rules, under Check before you share: each with how many places break it, to change or
 * remove, and a way to add one. Kept in the diagram file, so the whole team checks against the same rules.
 */
export default function RulesSection({ breaks, readOnly }: { breaks: Map<string, number>; readOnly: boolean }) {
  const diagram = useDiagramStore((state) => state.diagram);
  const rules = diagram.rules ?? [];
  const [editing, setEditing] = useState<string | null>(null);

  function add(kind: ArchitectureRule["kind"]) {
    const rule = newRule(kind);
    if (!useDiagramStore.getState().addRule(rule)) {
      toast.error(`A diagram can have up to ${MAX_RULES} rules.`);
      return;
    }
    setEditing(rule.id);
  }

  return (
    <section className="flex flex-col gap-2" aria-labelledby="rules-title">
      <h3 id="rules-title" className={SECTION_HEADING}>
        Your rules{rules.length ? ` · ${rules.length}` : ""}
      </h3>
      {!rules.length && (
        <p className="text-xs text-zinc-500">
          Rules your diagrams should keep, checked here on every tab: which components mustn’t connect, details everyone must fill in, allowed protocols.
        </p>
      )}
      <ul className="flex flex-col gap-1.5">
        {rules.map((rule) => {
          const count = breaks.get(rule.id) ?? 0;
          const open = editing === rule.id;
          return (
            <li key={rule.id} className="rounded-lg border border-zinc-200 px-3 py-2 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 text-sm">
                  <span className="block">{describeRule(rule, diagram)}</span>
                  <span className={`text-xs ${!ruleReady(rule) ? "text-zinc-500" : count ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"}`}>
                    {!ruleReady(rule) ? "Not finished: fill it in to check it" : count ? `Broken in ${count} place${count === 1 ? "" : "s"}` : "Kept everywhere"}
                  </span>
                </span>
                {!readOnly && (
                  <span className="flex shrink-0 gap-1">
                    <button type="button" className={SMALL_BUTTON} aria-expanded={open} onClick={() => setEditing(open ? null : rule.id)}>
                      {open ? "Done" : "Change"}
                    </button>
                    <button
                      type="button"
                      className={`${SMALL_BUTTON} text-red-600 dark:text-red-400`}
                      aria-label={`Remove the rule: ${describeRule(rule, diagram)}`}
                      onClick={() => useDiagramStore.getState().removeRule(rule.id)}
                    >
                      Remove
                    </button>
                  </span>
                )}
              </div>
              {open && !readOnly && (
                <div className="mt-3">
                  <RuleForm rule={rule} onChange={(next) => useDiagramStore.getState().updateRule(next)} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!readOnly && (
        <label className="flex items-center gap-2 text-sm">
          <span className="shrink-0 text-zinc-600 dark:text-zinc-400">Add a rule:</span>
          <select
            className={FIELD}
            value=""
            onChange={(event) => {
              if (event.target.value) add(event.target.value as ArchitectureRule["kind"]);
            }}
          >
            <option value="">Choose a kind of rule…</option>
            {RULE_KINDS.map((kind) => (
              <option key={kind.kind} value={kind.kind} title={kind.hint}>
                {kind.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </section>
  );
}
