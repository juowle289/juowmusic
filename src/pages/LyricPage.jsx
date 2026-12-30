import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import LikeButton from "@/components/LikeButton";
import AddToCollection from "@/components/collections/AddToCollection";
import usePageMeta, { toSnippet } from "@/hooks/usePageMeta";
import { ArrowDown, Share2 } from "lucide-react";
import SiteFooter from "@/components/SiteFooter";
import Loader from "@/components/Loader";
import Comments from "@/components/Comments";
import QASection from "@/components/QASection";
import VinylDisc from "@/components/VinylDisc";
import PartyBubbles from "@/components/PartyBubbles";
import LyricShareModal, {
  extractAccentColor,
} from "@/components/LyricShareModal";
import useInlineStyle from "@/hooks/useInlineStyle";
import useCoverPalette from "@/hooks/useCoverPalette";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import useLyricPlayer from "@/hooks/useLyricPlayer";
import usePersonalRecs from "@/hooks/usePersonalRecs";
import { findClickedLineIndex } from "@/lib/lyricLines";
import { usePlayerStore } from "@/stores/usePlayerStore";
import { useHeaderThemeStore } from "@/stores/useHeaderThemeStore";
import { cn } from "@/lib/utils";
import {
  adaptFirestoreSong,
  fetchFirestoreSong,
  getRecommendedSongs,
  incrementSongViews,
} from "@/lib/publicSongsCache";

import afterHours from "@/data/lyrics/afterHours.json";
import ballroomExtravaganza from "@/data/lyrics/ballroomExtravaganza.json";
import blue from "@/data/lyrics/blue.json";
import chungTaCuaTuongLai from "@/data/lyrics/chungTaCuaTuongLai.json";
import hayTraoChoAnh from "@/data/lyrics/hayTraoChoAnh.json";
import nerves from "@/data/lyrics/nerves.json";
import oneOfTheGirls from "@/data/lyrics/oneOfTheGirls.json";
import theColorViolet from "@/data/lyrics/theColorViolet.json";
import { handleImageError } from "@/lib/imageFallback";

const SONGS = {
  afterHours,
  ballroomExtravaganza,
  blue,
  chungTaCuaTuongLai,
  hayTraoChoAnh,
  nerves,
  oneOfTheGirls,
  theColorViolet,
};

export default function LyricPage() {
  const { slug } = useParams();
  const staticSong = SONGS[slug];

  // Admin-created songs live in Firestore, not in the SONGS map above - look
  // one up by slug only when it's not one of the hand-written songs, so
  // every existing page keeps rendering purely from the static import (no
  // network round-trip, no flash of a loading state).
  const [firestoreSong, setFirestoreSong] = useState(undefined); // undefined = not checked yet, null = checked, not found
  // Draft songs are hidden from the public; the admin's "Preview" link adds
  // ?preview=1 to open one anyway (and such a visit isn't counted as a view).
  const [searchParams] = useSearchParams();
  const allowDraft = searchParams.get("preview") === "1";
  useEffect(() => {
    if (staticSong) return undefined;
    let cancelled = false;
    setFirestoreSong(undefined);
    (async () => {
      const data = await fetchFirestoreSong(slug, { allowDraft });
      if (cancelled) return;
      if (!data) {
        setFirestoreSong(null);
        return;
      }
      const recommended = await getRecommendedSongs(slug, data);
      if (cancelled) return;
      setFirestoreSong(adaptFirestoreSong(slug, data, recommended));
      if (!allowDraft) incrementSongViews(slug);
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, staticSong, allowDraft]);

  const song = staticSong || firestoreSong || undefined;
  usePageMeta({
    title: song ? `${song.artistName} - ${song.songTitle} Lyrics` : undefined,
    description: song ? toSnippet(song.tinyAboutHtml || song.aboutHtml) || `Lyrics and meaning of ${song.songTitle} by ${song.artistName}.` : undefined,
    image: song?.coverSrc,
  });
  const stillCheckingFirestore = !staticSong && firestoreSong === undefined;
  useDocumentTitle(song?.docTitle);
  useInlineStyle(song?.customStyle);
  const palette = useCoverPalette(song?.coverSrc);
  // Each hand-written song's customStyle already sets its own border color
  // for the About/Q&A/Comments sections (":is(.about, .QapsA, .comments) {
  // border-bottom: ... }") - leave those alone. A song with no customStyle
  // (e.g. one created in the admin) had been falling back to a hardcoded
  // dark red instead; this uses the same cover-derived accent the header
  // already uses for those.
  const sectionBorderAccent = song?.customStyle ? null : palette.accent;

  // Tint the site header with the cover's flat dominant color (same hue as the
  // hero's gradient, just without the gradient). Cleared when leaving the page.
  const setHeaderTheme = useHeaderThemeStore((s) => s.setTheme);
  const clearHeaderTheme = useHeaderThemeStore((s) => s.clearTheme);
  const hasSong = Boolean(song);
  useEffect(() => {
    if (!hasSong) return undefined;
    setHeaderTheme({ bg: palette.solid, isLight: palette.isLight });
    return clearHeaderTheme;
  }, [hasSong, palette.solid, palette.isLight, setHeaderTheme, clearHeaderTheme]);
  useLyricPlayer(song);
  // Signed-in with some history / taste: the engine's picks come first; everyone else keeps song.recommended.
  const personalRecs = usePersonalRecs(song);

  // The vinyl behind the cover art should stay fully tucked out of sight
  // until this exact song is actually playing - only then does it slide
  // out from behind the cover and spin, instead of always being visible
  // (previously oversized + offset, so it permanently peeked out around
  // the cover's edges even at rest).
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const activeSlug = usePlayerStore((s) => s.currentSong?.slug);
  const requestSeek = usePlayerStore((s) => s.requestSeek);
  const isThisSongPlaying = isPlaying && activeSlug === song?.slug;

  const hasLineTimestamps =
    Array.isArray(song?.lineTimestamps) && song.lineTimestamps.length > 0;

  /** Click-to-seek: only wired up when this song actually has tapped
   * timestamps (see /tools/lyric-sync) - songs without them keep the lyric
   * block as plain, non-interactive text rather than a misleading
   * click-that-does-nothing. */
  const handleLyricClick = (event) => {
    if (!hasLineTimestamps || !lyricRef.current || !song.audioSrc) return;
    const lineIndex = findClickedLineIndex(lyricRef.current, event.target);
    if (lineIndex === null) return;
    const time = song.lineTimestamps[lineIndex];
    if (typeof time !== "number") return;
    requestSeek(time, {
      slug: song.slug,
      songTitle: song.songTitle,
      artistName: song.artistName,
      coverSrc: song.coverSrc,
      audioSrc: song.audioSrc,
    });
  };

  const lyricRef = useRef(null);
  const shareButtonRef = useRef(null);
  const [selectionBubble, setSelectionBubble] = useState(null); // { text, top, left }
  const [shareText, setShareText] = useState("");
  const [shareOpen, setShareOpen] = useState(false);

  // Lets people highlight a line or two of the lyrics and turn it into a
  // shareable image card (see LyricShareModal) - a small floating "Share"
  // button appears right above whatever they've just selected, but only
  // when the selection is inside the lyric block itself (not the About/Q&A
  // text further down the page).
  //
  // This deliberately reads the selection on mouseup/touchend, not on the
  // `selectionchange` event. `selectionchange` fires continuously - on every
  // single pixel the mouse moves while dragging - and calling setState that
  // often mid-drag caused constant re-renders that fought with the browser's
  // own native text-selection handling, making it nearly impossible to
  // select a precise partial line (the selection kept snapping/flickering
  // back). Only checking once the mouse button is released avoids touching
  // React state at all during the actual drag gesture.
  useEffect(() => {
    const readSelection = (event) => {
      // Clicking the floating "Share" button itself also fires this same
      // document-level mouseup (it bubbles up before the browser's `click`
      // event is dispatched). Without this check, that click would re-run
      // the selection check, find nothing new, and call setSelectionBubble
      // (null) - unmounting the button a beat before `click` actually
      // reaches it, so the click was silently swallowed and the modal never
      // opened. Selection handling should only ever react to mouseups that
      // happen out in the lyric text, not on the button it produces.
      if (shareButtonRef.current?.contains(event.target)) return;

      const sel = window.getSelection();
      const text = sel?.toString().trim();
      const container = lyricRef.current;

      if (
        !sel ||
        sel.isCollapsed ||
        !text ||
        !container ||
        !container.contains(sel.anchorNode)
      ) {
        setSelectionBubble(null);
        return;
      }
      if (text.length > 280) {
        setSelectionBubble(null);
        return;
      }

      const rect = sel.getRangeAt(0).getBoundingClientRect();
      // Touch screens show the OS's own Copy / Share callout above a selection, so the button
      // goes below it there. It is also kept clear of the fixed header and of the screen edges.
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      const edge = 56;
      setSelectionBubble({
        text,
        top: coarse ? rect.bottom + 14 : Math.max(rect.top - 46, 76),
        left: Math.min(Math.max(rect.left + rect.width / 2, edge), window.innerWidth - edge),
      });
    };

    const dismiss = () => setSelectionBubble(null);
    // Touch selections are finished by dragging handles, which touchend does not report: also look
    // once the selection has stopped changing (debounced, so it never fights the drag).
    let selectionTimer = 0;
    const onSelectionChange = () => {
      if (!window.matchMedia("(pointer: coarse)").matches) return;
      clearTimeout(selectionTimer);
      selectionTimer = setTimeout(() => readSelection({ target: document.body }), 350);
    };
    document.addEventListener("mouseup", readSelection);
    document.addEventListener("touchend", readSelection);
    document.addEventListener("selectionchange", onSelectionChange);
    window.addEventListener("scroll", dismiss, { passive: true });
    return () => {
      clearTimeout(selectionTimer);
      document.removeEventListener("mouseup", readSelection);
      document.removeEventListener("touchend", readSelection);
      document.removeEventListener("selectionchange", onSelectionChange);
      window.removeEventListener("scroll", dismiss);
    };
  }, []);

  const openShareCard = () => {
    if (!selectionBubble) return;
    setShareText(selectionBubble.text);
    setShareOpen(true);
    setSelectionBubble(null);
    window.getSelection()?.removeAllRanges();
  };

  // Bottom color of the hero's gradient (its lighter stop) - the fade below starts from it.
  const heroBottomColor = /#([0-9a-f]{6}) 100%/i.exec(palette.gradient)?.[0]?.split(' ')[0] ?? '#474747';

  if (!song) {
    if (stillCheckingFirestore) {
      return <Loader />;
    }
    return (
      <main className="flex min-h-dvh items-center justify-center px-8 pt-24 text-juow-soft">
        <h1 className="font-[family-name:var(--font-anton)] text-3xl">
          Song not found
        </h1>
      </main>
    );
  }

  // Personal picks first, topped up with the usual same-artist / popular list (no duplicates); the
  // song being read is never in either. Guests and brand-new accounts just get the usual list.
  const isPersonalized = Boolean(personalRecs?.length);
  // No About text -> no About section (and no "More" button in the hero pointing at it).
  const hasAbout = Boolean(song.aboutHtml?.replace(/<[^>]*>/g, "").trim());
  const baseRecs = song.recommended ?? [];
  const recs = isPersonalized
    ? [...personalRecs, ...baseRecs.filter((r) => !personalRecs.some((p) => p.link === r.link))].slice(0, 5)
    : baseRecs;

  return (
    <div className="lyric-page bg-detail">
      <Loader />
      {song.isDraft && (
        <div className="fixed inset-x-0 bottom-0 z-[200] bg-black px-4 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 text-center text-xs text-juow-accent">
          Draft preview - this song is not public yet.
        </div>
      )}

      {/* Hero: colored per-song gradient set via useInlineStyle(customStyle), white text.
          .song-hero is the scoped target for each song's customStyle "nav {...}" rule
          (see useInlineStyle) so it can't bleed into the site header's own <nav> menu.
          Two real flex columns with a gap (instead of viewport-wide absolute offsets)
          so the artwork and the text block never collide, at any zoom level. */}
      <nav
        id="song-hero"
        className="song-hero relative min-h-[25em] overflow-visible px-[5%] pb-6 pt-[calc(5rem+env(safe-area-inset-top))] sm:h-[25em] sm:px-[10%]"
        style={{ backgroundImage: palette.gradient }}
      >
        <div className="flex h-full flex-col gap-6 pb-2 sm:flex-row sm:flex-wrap sm:items-start sm:gap-8 sm:pb-0 md:flex-nowrap md:gap-12">
          {/* Left: vinyl + cover, own small relative box so their absolute
              positioning is local to it (not calculated against the full nav width).
              This box widens while playing (22em -> 28em) so the flex layout
              itself pushes the text column over by the same distance the vinyl
              slides out - otherwise the vinyl's peeking edge sits on top of the
              title/meta text instead of beside it. */}
          <div
            className={cn(
              "relative hidden h-[22em] shrink-0 transition-[width] duration-500 ease-out sm:block",
              isThisSongPlaying ? "w-[28em]" : "w-[22em]",
            )}
          >
            <VinylDisc
              labelId="hero"
              spinning={isThisSongPlaying}
              className={cn(
                "absolute left-0 top-0 size-[22em] transition-transform duration-500 ease-out [animation-duration:3s]",
                // Purely horizontal - it should peek out to the right from
                // behind the cover, not drift diagonally down-right.
                isThisSongPlaying ? "translate-x-[6em]" : "translate-x-0",
              )}
            />
            <img
              src={song.coverSrc}
              alt={song.songTitle}
              className="absolute left-0 top-0 size-[22em] object-cover shadow-2xl"
              onError={handleImageError}
            />
          </div>
          {/* Mobile cover: simple, non-overflowing, sits above the text block. */}
          <img
            src={song.coverSrc}
            alt={song.songTitle}
            className="relative z-[2] mx-auto size-40 object-cover shadow-[0_18px_35px_-8px_rgba(0,0,0,0.75)] sm:mx-0 sm:hidden"
            onError={handleImageError}
          />

          {/* Right: text column. flex-col + mt-auto on the meta row (instead of
              absolutely pinning it to the column's bottom) keeps title/about
              and meta from ever overlapping - meta simply flows after
              whatever height the about text actually ends up taking,
              however long that turns out to be, rather than both being
              positioned independently and assumed to never collide.
              Text color flips black/white based on the sampled cover
              brightness so it stays readable against any auto-generated
              background, light or dark. */}
          <div
            className={cn(
              "relative flex min-w-0 flex-1 flex-col self-stretch pt-2 sm:pt-4",
              palette.isLight ? "text-black" : "text-[#f5f5fc]",
            )}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <h1 className="font-[family-name:var(--font-anton)] text-[1.875rem] font-medium leading-tight md:text-5xl">
                  {song.songTitle}
                </h1>
                <LikeButton slug={slug} size="size-7 md:size-8" />
                <AddToCollection
                  circle
                  songs={[{ ...song, slug }]}
                  className="-ml-2 shrink-0"
                  buttonClassName="opacity-70 hover:opacity-100"
                  iconClassName="size-7 md:size-8"
                />
              </div>
              <h2
                className={cn(
                  "mt-3 text-[0.9375rem] [&_a:hover]:underline md:text-base",
                  palette.isLight
                    ? "text-black/70 [&_a]:text-black"
                    : "text-white/80 [&_a]:text-[#f5f5fc]",
                )}
                dangerouslySetInnerHTML={{ __html: song.songMetaHtml }}
              />
              <p
                className={cn(
                  "mt-1 text-sm",
                  palette.isLight
                    ? "text-black/60 [&_a]:text-black"
                    : "text-white/70 [&_a]:text-[#f5f5fc]",
                )}
                dangerouslySetInnerHTML={{ __html: song.producerHtml }}
              />

              <div className={cn("mt-4 hidden max-w-xl", hasAbout && "md:block")}>
                {/* Clamped to exactly 3 lines - the browser appends its own
                    "…" on whichever line the text gets cut off at. Width is
                    free (bounded only by the max-w-xl wrapper above), only
                    the line count is capped. */}
                <p
                  className={cn(
                    "line-clamp-3 text-sm leading-relaxed",
                    palette.isLight ? "text-black/70" : "text-white/80",
                  )}
                  dangerouslySetInnerHTML={{ __html: song.tinyAboutHtml }}
                />
                <a
                  href="#about"
                  className={cn(
                    "mt-2 inline-flex items-center gap-2 rounded-[2px] border px-2 py-0.5 text-sm hover:border-[#337ab7] hover:text-[#337ab7]",
                    palette.isLight
                      ? "border-black/50 text-black"
                      : "border-white text-[#f5f5fc]",
                  )}
                >
                  More <ArrowDown className="size-4" />
                </a>
              </div>
            </div>

            {/* Meta (date / viewers / views) - pushed to the bottom of the
                column by mt-auto, never overlapping the content above it. */}
            <div
              className={cn(
                "mt-auto flex flex-wrap gap-4 pt-4 text-xs [&_p]:flex [&_p]:items-center [&_p]:gap-1",
                palette.isLight ? "text-black/60" : "text-[#ddd]",
              )}
              dangerouslySetInnerHTML={{ __html: song.metaHtml }}
            />
          </div>
        </div>
      </nav>

      {/* Lyrics + About + Q&A + Comments: white background, black text (matches original main{background:#fff}) */}
      {/* Gradient fade from the hero's bottom colour into the page surface, so the
          hero and the body never meet on a hard horizontal edge. A full-width
          sibling of <nav>/<main> (negative percentage margins inside the padded
          <main> left strips of bare page colour at both screen edges). */}
      <div
        aria-hidden
        className="pointer-events-none -mt-px h-16 w-full sm:h-24"
        style={{ background: `linear-gradient(to bottom, ${heroBottomColor}, var(--detail-bg))` }}
      />

      <main className="bg-detail px-[5%] pb-32 sm:px-[10%]">
        <section
          id="lyrics"
          className="scroll-mt-24 flex flex-wrap justify-between gap-10 bg-detail py-8"
        >
          <div
            ref={lyricRef}
            onClick={handleLyricClick}
            className={cn(
              "lyric min-w-0 flex-1 text-detail-fg",
              hasLineTimestamps &&
                "[&_p:not(:has(q))]:cursor-pointer [&_p:not(:has(q))]:rounded-[2px] [&_p:not(:has(q))]:transition-colors [&_p:not(:has(q))]:hover:bg-detail-fg/5",
            )}
          >
            <div dangerouslySetInnerHTML={{ __html: song.lyricHtml }} />
          </div>

          <aside className="h-fit w-full shrink-0 pt-[4%] md:sticky md:top-24 md:w-80">
            <div className="mb-0 rounded-t-[2px] bg-detail-fg py-2 text-center text-lg leading-tight text-detail">
              You may also like
              {isPersonalized && <span className="block text-[0.7rem] font-normal opacity-70">Picked for you</span>}
            </div>
            {recs.map((rec) => (
              <Link
                to={rec.link}
                key={rec.link || rec.title}
                className="flex items-center gap-4 border-x border-b border-dashed border-detail-fg p-4 transition-colors hover:bg-detail-fg/10"
              >
                <img
                  src={rec.img}
                  alt={rec.title}
                  className="size-16 shrink-0 object-cover"
                  onError={handleImageError}
                />
                <div className="min-w-0">
                  <h3 className="truncate text-lg font-medium text-detail-fg">
                    {rec.title}
                  </h3>
                  <p className="truncate text-detail-fg/50">{rec.artist}</p>
                </div>
              </Link>
            ))}

            <PartyBubbles />
          </aside>
        </section>

        {/* Full width of main's content box (up to where the aside above ends),
            not the narrower 60% column the original design used. */}
        {hasAbout && (
        <section
          id="about"
          className="about scroll-mt-24 mb-12 border-b-[0.3em] px-4 py-12 sm:px-8 md:w-3/5 md:px-0"
          style={sectionBorderAccent ? { borderBottomColor: sectionBorderAccent } : undefined}
        >
          <h1 className="section-heading mb-8 text-detail-fg">About</h1>
          <div
            className="mx-auto max-w-3xl text-[1.05em] text-detail-fg [&_p]:mb-2 [&_p]:indent-4 [&_p]:leading-relaxed md:text-[1.2em]"
            dangerouslySetInnerHTML={{ __html: song.aboutHtml }}
          />
        </section>
        )}

        <QASection items={song.qa} accentColor={sectionBorderAccent} />
        <Comments slug={song.slug} accentColor={sectionBorderAccent} />
      </main>

      <SiteFooter dark accent={palette.accent} />

      {selectionBubble && (
        <button
          ref={shareButtonRef}
          type="button"
          onMouseDown={(e) => e.preventDefault()} // keep the text selection alive through the click
          onClick={openShareCard}
          style={{ top: selectionBubble.top, left: selectionBubble.left }}
          className="fixed z-[150] flex -translate-x-1/2 items-center gap-1.5 rounded-[2px] bg-black px-3 py-1.5 text-xs text-white shadow-xl transition-opacity"
        >
          <Share2 className="size-3.5" /> Share
        </button>
      )}

      <LyricShareModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        quote={shareText}
        songTitle={song.songTitle}
        artistName={song.artistName}
        coverSrc={song.coverSrc}
        accentColor={extractAccentColor(song.customStyle)}
      />
    </div>
  );
}
