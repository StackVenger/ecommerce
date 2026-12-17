/** The signed-in admin, as far as these rules need. */
export interface AccountViewer {
  id?: string;
  role?: string;
}

/**
 * What the signed-in admin may do to an account. Mirrors the API rules:
 * nobody deactivates or deletes themselves; only a super admin touches a
 * super admin; an admin deletes only accounts without orders (deactivate
 * the rest); a super admin deletes anyone else.
 */
export function accountActions(
  target: { id: string; role?: string; orderCount: number },
  viewer: AccountViewer | null | undefined,
): { isSelf: boolean; canToggle: boolean; canDelete: boolean; deleteBlocked: string | null } {
  const isSelf = Boolean(viewer?.id) && viewer?.id === target.id;
  const isSuper = viewer?.role === 'SUPER_ADMIN';
  const protectedTarget = target.role === 'SUPER_ADMIN' && !isSuper;
  let deleteBlocked: string | null = null;
  if (isSelf) {
    deleteBlocked = 'You can’t delete your own account';
  } else if (protectedTarget) {
    deleteBlocked = 'Only a super admin can delete a super admin';
  } else if (target.orderCount > 0 && !isSuper) {
    deleteBlocked = `Has ${target.orderCount} order${target.orderCount === 1 ? '' : 's'}, so only a super admin can delete it. Deactivate it instead.`;
  }
  return {
    isSelf,
    canToggle: !isSelf && !protectedTarget,
    canDelete: deleteBlocked === null,
    deleteBlocked,
  };
}

/** The confirm-dialog text for deleting an account. */
export function deleteAccountDescription(orderCount: number): string {
  const removed = 'Removes the account with its saved addresses, cart, wishlist and reviews.';
  return orderCount > 0
    ? `${removed} Their ${orderCount} order${orderCount === 1 ? '' : 's'} stay in Orders with their name, email and phone. This can’t be undone.`
    : `${removed} This can’t be undone.`;
}
