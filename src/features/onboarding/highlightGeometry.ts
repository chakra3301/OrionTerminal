export type Rect = { left: number; top: number; width: number; height: number };

const clips = /^(auto|scroll|hidden|clip)$/;

export function measureHighlight(root: ParentNode | null, selector?: string): Rect | null {
  if (!selector) return null;
  for (const element of root?.querySelectorAll(selector) ?? []) {
    const bounds = element.getBoundingClientRect();
    if (!bounds.width || !bounds.height) continue;
    let left = Math.max(0, bounds.left - 4);
    let top = Math.max(0, bounds.top - 4);
    let right = Math.min(innerWidth, bounds.right + 4);
    let bottom = Math.min(innerHeight, bounds.bottom + 4);
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      const boundary = parent.getBoundingClientRect();
      if (clips.test(style.overflowX || style.overflow)) {
        left = Math.max(left, boundary.left);
        right = Math.min(right, boundary.right);
      }
      if (clips.test(style.overflowY || style.overflow)) {
        top = Math.max(top, boundary.top);
        bottom = Math.min(bottom, boundary.bottom);
      }
    }
    if (right > left && bottom > top) return { left, top, width: right - left, height: bottom - top };
  }
  return null;
}
