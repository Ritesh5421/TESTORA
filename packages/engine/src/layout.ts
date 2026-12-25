import type { Page } from 'playwright';
import type { Viewport } from '@wta/contracts';
import { buildIssue, type BuildIssueOptions } from './checks.js';

interface LayoutElement {
  selector: string;
  label: string;
  tag: string;
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
  control: boolean;
}

interface LayoutSnapshot {
  scrollWidth: number;
  viewportWidth: number;
  elements: LayoutElement[];
  overlaps: Array<{ a: number; b: number }>;
}

export interface LayoutOutcome {
  issues: ReturnType<typeof buildIssue>[];
  error?: string;
}

function viewportOptions(
  viewport: Viewport,
  selector: string | null,
  discriminator: string,
  extra: Omit<BuildIssueOptions, 'viewport' | 'selector' | 'discriminator'> = {},
): BuildIssueOptions {
  return {
    ...extra,
    selector,
    viewport: viewport.name,
    discriminator: `${viewport.name}\u0000${discriminator}`,
  };
}

/** Measures one viewport and returns deterministic layout findings. */
export async function collectLayoutIssues(
  page: Page,
  pageUrl: string,
  viewport: Viewport,
): Promise<LayoutOutcome> {
  try {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(75);
    const snapshot = await page.evaluate((): LayoutSnapshot => {
      const selectorOf = (element: Element): string => {
        if (element.id) return `#${CSS.escape(element.id)}`;
        const tag = element.tagName.toLowerCase();
        const name = element.getAttribute('name');
        if (name) return `${tag}[name="${name.replace(/"/g, "'")}"]`;
        const parent = element.parentElement;
        if (!parent) return tag;
        const siblings = [...parent.children].filter((child) => child.tagName === element.tagName);
        const index = siblings.indexOf(element) + 1;
        return `${selectorOf(parent)} > ${tag}:nth-of-type(${Math.max(1, index)})`;
      };

      const interactive = [
        ...document.querySelectorAll<HTMLElement>(
          'a[href],button,input,select,textarea,[role="button"],[role="link"],[tabindex]:not([tabindex="-1"])',
        ),
      ].slice(0, 250);

      const elements: LayoutElement[] = [];
      for (const element of interactive) {
        if (element instanceof HTMLInputElement && element.type === 'hidden') continue;
        const style = window.getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        const tag = element.tagName.toLowerCase();
        const control =
          ['button', 'input', 'select', 'textarea'].includes(tag) ||
          element.getAttribute('role') === 'button';
        const visible =
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          style.visibility !== 'collapse' &&
          style.opacity !== '0';
        elements.push({
          selector: selectorOf(element).slice(0, 180),
          label: (
            element.getAttribute('aria-label') ??
            element.textContent ??
            element.getAttribute('value') ??
            ''
          )
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120),
          tag,
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
          visible,
          control,
        });
      }

      const overlaps: Array<{ a: number; b: number }> = [];
      for (let a = 0; a < elements.length && overlaps.length < 20; a += 1) {
        const first = elements[a];
        if (!first?.visible) continue;
        for (let b = a + 1; b < elements.length && overlaps.length < 20; b += 1) {
          const second = elements[b];
          if (!second?.visible) continue;
          const xOverlap =
            Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
          const yOverlap =
            Math.min(first.y + first.height, second.y + second.height) -
            Math.max(first.y, second.y);
          if (xOverlap > 4 && yOverlap > 4) {
            overlaps.push({ a, b });
          }
        }
      }

      return {
        scrollWidth: Math.max(
          document.documentElement.scrollWidth,
          document.body?.scrollWidth ?? 0,
        ),
        viewportWidth: window.innerWidth,
        elements,
        overlaps,
      };
    });

    const issues: ReturnType<typeof buildIssue>[] = [];

    if (snapshot.scrollWidth > snapshot.viewportWidth + 2) {
      issues.push(
        buildIssue(
          'LAYOUT_HORIZONTAL_OVERFLOW',
          pageUrl,
          viewportOptions(viewport, null, `overflow\u0000${snapshot.scrollWidth}`, {
            evidence: {
              metadata: {
                scrollWidth: snapshot.scrollWidth,
                viewportWidth: snapshot.viewportWidth,
                overflowPx: snapshot.scrollWidth - snapshot.viewportWidth,
              },
            },
          }),
        ),
      );
    }

    let zeroSize = 0;
    let offscreen = 0;
    for (const element of snapshot.elements) {
      if (!element.visible) continue;

      if (element.width < 2 || element.height < 2) {
        if (zeroSize >= 20) continue;
        zeroSize += 1;
        issues.push(
          buildIssue(
            'LAYOUT_ZERO_SIZE_CONTROL',
            pageUrl,
            viewportOptions(viewport, element.selector, `zero-size\u0000${element.selector}`, {
              evidence: {
                boundingBox: {
                  x: element.x,
                  y: element.y,
                  width: element.width,
                  height: element.height,
                },
                snippet: element.label,
                metadata: { tag: element.tag },
              },
            }),
          ),
        );
        continue;
      }

      if (element.x + element.width <= 0 || element.x >= snapshot.viewportWidth) {
        if (offscreen >= 20) continue;
        offscreen += 1;
        issues.push(
          buildIssue(
            'LAYOUT_OFFSCREEN_CONTROL',
            pageUrl,
            viewportOptions(viewport, element.selector, `offscreen\u0000${element.selector}`, {
              evidence: {
                boundingBox: {
                  x: element.x,
                  y: element.y,
                  width: element.width,
                  height: element.height,
                },
                snippet: element.label,
              },
            }),
          ),
        );
      }

      if (
        viewport.name === 'mobile' &&
        element.control &&
        (element.width < 44 || element.height < 44)
      ) {
        issues.push(
          buildIssue(
            'LAYOUT_SMALL_TAP_TARGET',
            pageUrl,
            viewportOptions(viewport, element.selector, `tap-target\u0000${element.selector}`, {
              evidence: {
                boundingBox: {
                  x: element.x,
                  y: element.y,
                  width: element.width,
                  height: element.height,
                },
                snippet: element.label,
                metadata: { minWidth: 44, minHeight: 44 },
              },
            }),
          ),
        );
      }
    }

    for (const overlap of snapshot.overlaps.slice(0, 20)) {
      const first = snapshot.elements[overlap.a];
      const second = snapshot.elements[overlap.b];
      if (!first || !second) continue;
      issues.push(
        buildIssue(
          'LAYOUT_OVERLAP',
          pageUrl,
          viewportOptions(
            viewport,
            first.selector,
            `overlap\u0000${first.selector}\u0000${second.selector}`,
            {
              evidence: {
                boundingBox: {
                  x: first.x,
                  y: first.y,
                  width: first.width,
                  height: first.height,
                },
                snippet: `${first.label || first.tag} overlaps ${second.label || second.tag}`,
                metadata: { selectorA: first.selector, selectorB: second.selector },
              },
            },
          ),
        ),
      );
    }

    return { issues };
  } catch (error) {
    return {
      issues: [],
      error: error instanceof Error ? error.message.slice(0, 1_000) : String(error).slice(0, 1_000),
    };
  }
}
