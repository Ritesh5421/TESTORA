import type { Page } from 'playwright';

export interface ExtractedLink {
  /** Raw href as authored (used for placeholder and fragment checks). */
  href: string;
  /** Absolute URL as resolved by the browser. */
  absoluteHref: string;
  text: string;
}

export interface ExtractedImage {
  src: string;
  rawSrc: string;
  alt: string;
  hasAltAttribute: boolean;
  naturalWidth: number;
  complete: boolean;
}

export interface ExtractedFormControl {
  tag: string;
  type: string;
  name: string;
  id: string;
  required: boolean;
  requiredIndicated: boolean;
  disabled: boolean;
  label: string;
}

export interface ExtractedForm {
  action: string;
  rawAction: string;
  method: string;
  hasVisibleSubmit: boolean;
  controls: ExtractedFormControl[];
}

export interface ExtractedResource {
  url: string;
  initiatorType: string;
  transferSize: number;
  durationMs: number;
}

export interface ExtractedPage {
  title: string;
  metaDescription: string;
  metaRobots: string;
  hasViewportMeta: boolean;
  headings: string[];
  h1s: string[];
  ids: string[];
  links: ExtractedLink[];
  images: ExtractedImage[];
  forms: ExtractedForm[];
  unownedControls: ExtractedFormControl[];
  duplicateIds: string[];
  resources: ExtractedResource[];
  formCount: number;
  controlCount: number;
  wordCount: number;
  domNodes: number;
  textSample: string;
  scrollWidth: number;
  scrollHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

/** Extracts a bounded, deterministic snapshot of the rendered DOM. */
export async function extractPage(page: Page): Promise<ExtractedPage> {
  return page.evaluate(() => {
    const isVisible = (element: HTMLElement): boolean => {
      const style = window.getComputedStyle(element);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.visibility === 'collapse'
      ) {
        return false;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const text = (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim();
    const h1s = [...document.querySelectorAll('h1')]
      .slice(0, 25)
      .map((element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((value) => value.length > 0);
    const headings = [...document.querySelectorAll('h1,h2,h3')]
      .slice(0, 50)
      .map((element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((value) => value.length > 0);

    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
      .map((anchor) => ({
        href: anchor.getAttribute('href') ?? '',
        absoluteHref: anchor.href,
        text: (anchor.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
      }))
      .filter((link) => link.href.length > 0 || link.absoluteHref.length > 0)
      .slice(0, 1_000);

    const images = [...document.querySelectorAll<HTMLImageElement>('img')]
      .map((image) => ({
        src: image.currentSrc || image.src,
        rawSrc: image.getAttribute('src') ?? '',
        alt: image.getAttribute('alt') ?? '',
        hasAltAttribute: image.hasAttribute('alt'),
        naturalWidth: image.naturalWidth,
        complete: image.complete,
      }))
      .slice(0, 500);

    const allIds = [...document.querySelectorAll<HTMLElement>('[id]')]
      .map((element) => element.id)
      .filter((id) => id.length > 0)
      .slice(0, 1_000);
    const idCounts = new Map<string, number>();
    for (const id of allIds) idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
    const duplicateIds = [...idCounts.entries()]
      .filter(([, count]) => count > 1)
      .map(([id]) => id)
      .slice(0, 50);

    const labelText = (control: Element): string => {
      const labels = [...((control as HTMLInputElement).labels ?? [])]
        .map((label) => label.textContent ?? '')
        .join(' ');
      const aria = control.getAttribute('aria-label') ?? '';
      return `${labels} ${aria}`.replace(/\s+/g, ' ').trim().slice(0, 500);
    };

    const requiredIndicator = (control: HTMLElement, label: string): boolean => {
      const nearby = `${label} ${control.getAttribute('aria-describedby') ?? ''}`;
      if (/\*|\(required\)|\brequired\b/i.test(nearby)) return true;
      const describedBy = control.getAttribute('aria-describedby');
      if (describedBy) {
        for (const id of describedBy.split(/\s+/)) {
          const element = document.getElementById(id);
          if (element && /\*|\(required\)|\brequired\b/i.test(element.textContent ?? '')) {
            return true;
          }
        }
      }
      const container = control.closest('label, .field, .form-field, .form-group');
      if (container && /\*|\(required\)|\brequired\b/i.test(container.textContent ?? '')) {
        return true;
      }
      return false;
    };

    const describeControl = (control: Element): ExtractedFormControl => {
      const input = control as HTMLInputElement;
      const label = labelText(control);
      const required =
        input.required === true ||
        (control.getAttribute('aria-required') ?? '').toLowerCase() === 'true';
      return {
        tag: control.tagName.toLowerCase(),
        type: control instanceof HTMLInputElement ? input.type || 'text' : '',
        name: control.getAttribute('name') ?? '',
        id: control.id ?? '',
        required,
        requiredIndicated: required ? requiredIndicator(control as HTMLElement, label) : true,
        disabled: input.disabled === true,
        label: label.slice(0, 300),
      };
    };

    const visibleControl = (control: Element): boolean => {
      if (control instanceof HTMLInputElement && control.type === 'hidden') return false;
      return isVisible(control as HTMLElement);
    };

    const forms = [...document.querySelectorAll<HTMLFormElement>('form')]
      .slice(0, 25)
      .map((form) => {
        const controls = [
          ...form.querySelectorAll<HTMLElement>('input,select,textarea,[contenteditable="true"]'),
        ]
          .filter(visibleControl)
          .slice(0, 200)
          .map(describeControl);

        const submitControls = [...form.querySelectorAll<HTMLElement>('button,input')].filter(
          (control) => {
            if (!isVisible(control)) return false;
            if (control instanceof HTMLButtonElement) {
              return (control.type || 'submit') === 'submit' && !control.disabled;
            }
            if (control instanceof HTMLInputElement) {
              return ['submit', 'image'].includes(control.type) && !control.disabled;
            }
            return false;
          },
        );

        return {
          action: form.action,
          rawAction: form.getAttribute('action') ?? '',
          method: (form.getAttribute('method') ?? 'get').toLowerCase(),
          hasVisibleSubmit: submitControls.length > 0,
          controls,
        };
      });

    const unownedControls = [
      ...document.querySelectorAll<HTMLElement>('input,select,textarea,[contenteditable="true"]'),
    ]
      .filter((control) => control.closest('form') === null && visibleControl(control))
      .slice(0, 200)
      .map(describeControl);

    const controlCount =
      forms.reduce((total, form) => total + form.controls.length, 0) + unownedControls.length;

    const resources = performance
      .getEntriesByType('resource')
      .slice(0, 500)
      .map((entry) => {
        const resource = entry as PerformanceResourceTiming;
        return {
          url: resource.name,
          initiatorType: resource.initiatorType,
          transferSize: Number.isFinite(resource.transferSize) ? resource.transferSize : 0,
          durationMs: Number.isFinite(resource.duration) ? Math.round(resource.duration) : 0,
        };
      })
      .filter(
        (resource) => resource.url.startsWith('http://') || resource.url.startsWith('https://'),
      );

    return {
      title: (document.title ?? '').trim().slice(0, 2_000),
      metaDescription: (
        document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content ?? ''
      )
        .trim()
        .slice(0, 2_000),
      metaRobots: (document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content ?? '')
        .trim()
        .slice(0, 1_000),
      hasViewportMeta: document.querySelector('meta[name="viewport"]') !== null,
      headings,
      h1s,
      ids: [...new Set(allIds)].slice(0, 1_000),
      links,
      images,
      forms,
      unownedControls,
      duplicateIds,
      resources,
      formCount: forms.length,
      controlCount,
      wordCount: text.length === 0 ? 0 : text.split(' ').filter(Boolean).length,
      domNodes: document.querySelectorAll('*').length,
      textSample: text.slice(0, 2_000),
      scrollWidth: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0),
      scrollHeight: Math.max(
        document.documentElement.scrollHeight,
        document.body?.scrollHeight ?? 0,
      ),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    };
  });
}

/** Bounded scroll to trigger common lazy-loading patterns. */
export async function scrollToLoadLazyContent(page: Page, maxSteps = 8): Promise<void> {
  try {
    for (let step = 0; step < maxSteps; step += 1) {
      const complete = await page.evaluate(() => {
        const height = Math.max(
          document.documentElement.scrollHeight,
          document.body?.scrollHeight ?? 0,
        );
        const next = window.scrollY + window.innerHeight;
        window.scrollTo(0, Math.min(next, height));
        return next >= height;
      });
      if (complete) break;
      await page.waitForTimeout(50);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
  } catch {
    // Lazy-load scrolling is best effort and must never fail a scan.
  }
}
