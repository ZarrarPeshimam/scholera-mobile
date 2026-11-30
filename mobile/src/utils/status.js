// How each result status is presented. Every status has a text label, so colour is never the only cue.
export const STATUS_META = {
  graded: { label: 'Graded', tone: 'success' },
  late: { label: 'Late', tone: 'warning' },
  missing: { label: 'Missing', tone: 'danger' },
  pending: { label: 'Pending', tone: 'warning' },
};

export function getStatusMeta(status) {
  return STATUS_META[status] || { label: status, tone: 'neutral' };
}
