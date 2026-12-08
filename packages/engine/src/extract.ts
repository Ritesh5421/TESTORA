import type { Page } from 'playwright';

export interface ExtractedLink {
  href: string;
  text: string;
}

export interface ExtractedImage {
  src: string;
  alt: string;
  naturalWidth: number;
  complete: boolean;
}

export interface ExtractedPage {
  title: string;
  metaDescription: string;
  headings: string[];
  links: ExtractedLink[];
  images: ExtractedImage[];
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
    const text = (document.body?.innerText ?? '').replace(/\s+/g, ' ').trim();
    const headings = [...document.querySelectorAll('h1,h2,h3')]
      .slice(0, 50)
      .map((element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim())
      .filter((value) => value.length > 0);

    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')]
      .map((anchor) => ({
        href: anchor.href,
        text: (anchor.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
      }))
      .filter((link) => link.href.startsWith('http://') || link.href.startsWith('https://'));

    const images = [...document.querySelectorAll<HTMLImageElement>('img')].map((image) => ({
      src: image.currentSrc || image.src,
      alt: image.getAttribute('alt') ?? '',
      naturalWidth: image.naturalWidth,
      complete: image.complete,
    }));

    const forms = [...document.querySelectorAll('form')];
    const controlCount = forms.reduce(
      (total, form) =>
        total +
        form.querySelectorAll('input,select,textarea,button,[contenteditable="true"]').length,
      0,
    );

    return {
      title: (document.title ?? '').trim().slice(0, 2_000),
      metaDescription: (
        document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content ?? ''
      )
        .trim()
        .slice(0, 2_000),
      headings,
      links: links.slice(0, 1_000),
      images: images.slice(0, 500),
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
