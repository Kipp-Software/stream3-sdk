// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Kipp Software
/** Highest score, earliest arrival. Stable ties retain provider order. */
export function compareRank(a: readonly [number, number], b: readonly [number, number]) {
  return b[0] - a[0] || a[1] - b[1];
}
export function eligible(
  viewer: { role: string; groups: readonly string[]; bot: boolean; subscribed: boolean },
  policy: {
    excludeRoles?: readonly string[];
    excludeGroups?: readonly string[];
    subscribedOnly?: boolean;
    includeBots?: boolean;
  },
) {
  return (
    (policy.includeBots || !viewer.bot) &&
    (!policy.subscribedOnly || viewer.subscribed) &&
    !policy.excludeRoles?.includes(viewer.role) &&
    !viewer.groups.some((group) => policy.excludeGroups?.includes(group))
  );
}
