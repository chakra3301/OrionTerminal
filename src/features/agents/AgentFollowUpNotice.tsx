import type { useAgentFollowUp } from "./useAgentFollowUp";

export function AgentFollowUpNotice({ followUp }: { followUp: ReturnType<typeof useAgentFollowUp> }) {
  const { item, error, working, matching, automatic, canSend } = followUp;
  if (error) return (
    <div className="ot-agent-notice ot-agent-follow-up error" role="alert">
      <span>{error}</span>
      <button type="button" className="ui-button" onClick={followUp.retry}>Retry</button>
    </div>
  );
  if (!item) return null;
  const status = item.state === "sending"
    ? working ? "Sending follow-up" : "Delivery uncertain"
    : automatic ? "Queued" : matching ? "Saved follow-up" : "Workspace changed";
  return (
    <div className="ot-agent-notice ot-agent-follow-up" role="status">
      <span title={item.message.text}>{status} · {item.message.text}</span>
      {canSend && !automatic && (
        <button type="button" className="ui-button" onClick={followUp.send}>Send follow-up</button>
      )}
      <button type="button" className="ui-button" disabled={working} onClick={() => void followUp.edit()}>
        {item.state === "sending" || !matching ? "Review follow-up" : "Edit follow-up"}
      </button>
    </div>
  );
}
