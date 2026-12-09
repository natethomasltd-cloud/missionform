// Turn a database refusal into words a church volunteer can act on. withUser() has already wrapped the error
// in a DbError that keeps the Postgres code (42501 permission, 23505 duplicate); trigger refusals keep their text.
export function plainKnowledgeError(e: unknown): string {
  const code = (e as { code?: string })?.code;
  const m = e instanceof Error ? e.message : String(e);
  if (code === '42501') return 'You don’t have permission to do that here.';
  if (code === '23505' && (e as { constraint?: string })?.constraint === 'pathway_includes_one_active') return 'It’s already included there.';
  if (/only be included in that ministry/.test(m)) return 'A ministry’s document can only be included in that ministry’s pathways.';
  if (/that document is archived/.test(m)) return 'Restore the document before including it in pathways.';
  if (/activity keys must be unique|every step needs a title|only require steps/.test(m)) return 'A pathway it goes into has a problem to fix first. Open it in the pathway studio.';
  if (code === '23505') return 'This document already has a draft or a revision in review. Finish that one first.';
  if (/only a draft can be edited|immutable/.test(m)) return 'Only a draft can be changed. Withdraw it from review first.';
  if (/can't go from/.test(m)) return 'That step isn’t possible from where this revision is now.';
  if (/only a named approver/.test(m)) return 'Only someone your church has named to approve this kind of document can do that.';
  if (/choose the ministry/.test(m)) return 'Choose which ministry this template is for.';
  if (/only church admins and staff can adopt/.test(m)) return 'Only church admins and staff can adopt a template.';
  if (/approver must be the signed-in person/.test(m)) return 'Approvals are recorded in your own name only.';
  return 'That didn’t save. Try again, and if it keeps happening, tell your church admin.';
}

