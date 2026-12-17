/** The signed-in admin, as far as these rules need. */
export interface AccountViewer {
  id?: string;
  role?: string;
}

/**
 * What the signed-in admin may do to an account. Mirrors the API rules:
 * nobody deactivates or deletes themselves; only a super admin touches a
 * super admin; only a super admin deletes, and never an account with orders
 * (deactivate it instead).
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
  } else if (!isSuper) {
    deleteBlocked = 'Only a super admin can delete accounts. Deactivate it instead.';
  } else if (target.orderCount > 0) {
    deleteBlocked = `Has ${target.orderCount} order${target.orderCount === 1 ? '' : 's'}, so it can’t be deleted. Deactivate it instead.`;
  }
  return {
    isSelf,
    canToggle: !isSelf && !protectedTarget,
    canDelete: deleteBlocked === null,
    deleteBlocked,
  };
}

/** The confirm-dialog text for deleting an account (only ones without orders can be). */
export function deleteAccountDescription(_orderCount = 0): string {
  return 'Removes the account with its saved addresses, cart, wishlist and reviews. This can’t be undone.';
}
