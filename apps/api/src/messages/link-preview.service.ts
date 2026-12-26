import { Injectable, Logger } from '@nestjs/common';
import type { MessageEmbed } from '@dracord/types';
import { assertPublicHost } from './public-host';

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const MAX_EMBEDS = 3;
const FETCH_TIMEOUT_MS = 3500;
const MAX_BODY = 512_000;
const MAX_REDIRECTS = 4;

@Injectable()
export class LinkPreviewService {
  private readonly logger = new Logger(LinkPreviewService.name);

  extractUrls(content: string): string[] {
    const matches = content.match(URL_RE) ?? [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of matches) {
      const cleaned = raw.replace(/[.,;:!?)]+$/, '');
      if (seen.has(cleaned)) continue;
      seen.add(cleaned);
      out.push(cleaned);
      if (out.length >= MAX_EMBEDS) break;
    }
    return out;
  }

  async buildEmbeds(content: string): Promise<MessageEmbed[]> {
    const trimmed = content.trim();
    // Sticker / emoji-only — link preview üretme (URL kartı görselin altında tekrarlanır)
    if (/^sticker:\S+$/u.test(trimmed) || /^\p{Extended_Pictographic}$/u.test(trimmed)) {
      return [];
    }
    const urls = this.extractUrls(content);
    if (!urls.length) return [];
    const embeds: MessageEmbed[] = [];
    for (const url of urls) {
      try {
        const embed = await this.fetchEmbed(url);
        if (embed) embeds.push(embed);
      } catch (err) {
        this.logger.debug(`Link preview failed for ${url}: ${String(err)}`);
      }
    }
    return embeds;
  }

  private async fetchEmbed(url: string): Promise<MessageEmbed | null> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return null;
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await this.fetchPublic(parsed, controller.signal);
      // Yalnız alan adı yazan boş kart üretme; mesajdaki tam bağlantı yeterli
      if (!res?.ok) return null;
      const ctype = res.headers.get('content-type') ?? '';
      if (!ctype.includes('text/html') && !ctype.includes('application/xhtml')) return null;
      const buf = await res.arrayBuffer();
      const slice = buf.byteLength > MAX_BODY ? buf.slice(0, MAX_BODY) : buf;
      const html = new TextDecoder('utf-8').decode(slice);
      return this.parseOg(url, html, parsed.hostname);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Her yönlendirmede adresi yeniden denetler: iç ağdaki servisler önizlenemez */
  private async fetchPublic(start: URL, signal: AbortSignal): Promise<Response | null> {
    let target = start;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertPublicHost(target);
      const res = await fetch(target, {
        method: 'GET',
        redirect: 'manual',
        signal,
        headers: {
          'User-Agent': 'DracordBot/1.0 (+https://dracord.com.tr)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
      if (!location) return res;
      await res.body?.cancel();
      target = new URL(location, target);
    }
    return null;
  }

  private parseOg(url: string, html: string, fallbackHost: string): MessageEmbed | null {
    const meta = (prop: string): string | null => {
      const re = new RegExp(
        `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["'][^>]*>`,
        'i',
      );
      const re2 = new RegExp(
        `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["'][^>]*>`,
        'i',
      );
      const m = html.match(re) ?? html.match(re2);
      return m?.[1]?.trim() ? this.decodeEntities(m[1].trim()) : null;
    };
    const titleTag = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
    const title = meta('og:title') ?? meta('twitter:title') ?? (titleTag ? this.decodeEntities(titleTag) : null);
    const description =
      meta('og:description') ?? meta('twitter:description') ?? meta('description');
    let imageUrl = meta('og:image') ?? meta('twitter:image');
    if (imageUrl) {
      try {
        imageUrl = new URL(imageUrl, url).toString();
      } catch {
        imageUrl = null;
      }
    }
    if (!title && !description && !imageUrl) return null;
    const siteName = meta('og:site_name') ?? fallbackHost;
    return {
      url,
      title: title ?? fallbackHost,
      description,
      imageUrl,
      siteName,
    };
  }

  private decodeEntities(s: string): string {
    return s
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'");
  }
}
