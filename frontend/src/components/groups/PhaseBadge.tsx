import { Badge } from "../ui";
import { GroupStatus, PHASE_LABEL, PHASE_TONE, STATUS_LABEL, STATUS_TONE, Phase } from "../../lib/phase";

export function StatusBadge({ status }: { status: GroupStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot pulse={status === GroupStatus.Active}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function PhaseBadge({ phase }: { phase: Phase }) {
  return (
    <Badge tone={PHASE_TONE[phase]} dot pulse={phase !== Phase.Completed && phase !== Phase.Cancelled}>
      {PHASE_LABEL[phase]}
    </Badge>
  );
}

export function VisibilityBadge({ inviteOnly }: { inviteOnly: boolean }) {
  return <Badge tone={inviteOnly ? "warning" : "neutral"}>{inviteOnly ? "Invite only" : "Public"}</Badge>;
}
