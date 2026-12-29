/* HTML13.00 Phase 1. JL engine and box placement retained from HTML12.02.
 * One ordered data sequence; one current modal node; no large-image preload pool.
 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const grid = $('grid'), modal = $('modal'), stage = $('stage'), info = $('info');
  const headerNav = document.querySelector('.index-header-nav');
  const infoButton = $('nav-info');
  const navToggle = $('nav-toggle');
  let menuOpen = false;
  // カテゴリーのページも同じスクリプトを使い、portfolio-data.jsから該当するものだけを並べる
  // beauty.html＝categoryに"beauty"を含む写真／editorial.html＝それ以外の写真すべて
  // cover.html＝categoryに"cover"を含む写真（EDITORIALやBEAUTYにもそのまま出る）
  // categoryは"overview"でも["overview", "beauty"]でもよい。mediaの1枚に書いたものは、作品のcategoryに足される
  const view = document.body.dataset.view;
  const inView = ({project, media}) => {
    if (!view) return true;
    if (media.type === 'video') return false; // 動画はOVERVIEWだけに出す
    const categories = [project.category, media.category].flat();
    return view === 'editorial' ? !categories.includes('beauty') : categories.includes(view);
  };
  // COVER・BEAUTYは1行2〜3点で大きく並べる。EDITORIALはOVERVIEWと同じ並べ方
  const largeRows = view === 'cover' || view === 'beauty';
  const sequence = window.PORTFOLIO_PROJECTS.flatMap(project => project.media.map(media => ({project, media}))).filter(inView);
  const fine = () => matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // 1列表示（スマホ・タブレット縦）かどうか。条件はoverview-sidebar.cssの--single-column
  let single = false;
  let selected = -1, current = -1, active = null, returnFocus, scrollY = 0;
  let wheelSum = 0, wheelLast = 0, wheelCooldown = 0, gesture = null;
  // Two-node slide transition state: `liveNode` is the settled, currently-visible media
  // element (the one drag/keyboard/wheel act on); `transitioning` locks out new navigation
  // input for the duration of a committed slide so inputs never overlap animations.
  let liveNode = null, transitioning = false, activeAnimations = [];
  const SLIDE_MS = 280, SLIDE_EASING = 'ease-out';
  // Neighbor preloading: warms the browser's network+decode cache for the media one step
  // ahead/behind the current index (wrapping across the page sequence), so by the time
  // the user actually navigates there the image is already fetched/decoded. Never awaited
  // by navigation itself, so it can never slow down the response to input.
  const preloadedSrcs = new Set();
  function preloadMedia(index) {
    const m = sequence[index]?.media;
    if (!m || m.type === 'video' || preloadedSrcs.has(m.full)) return;
    preloadedSrcs.add(m.full);
    const img = new Image();
    img.src = m.full;
    img.decode?.().catch(() => {});
  }
  function preloadNeighbors(index) {
    const n = sequence.length;
    preloadMedia((index + 1) % n);
    preloadMedia((index - 1 + n) % n);
  }

  function caption(target, index) {
    target.replaceChildren();
    if (index < 0) return;
    const p = sequence[index].project;
    [p.title, p.line1, p.line2].filter(Boolean).forEach(text => {
      const line = document.createElement('span'); line.textContent = text; target.append(line);
    });
  }
  const videos = new Set();
  const visibleVideos = new Set();
  let player = null; // 1列表示で動画をタップしたときの全画面プレーヤー

  function syncVideos() {
    for (const video of videos) {
      if (!active && !player && !document.hidden && visibleVideos.has(video)) {
        if (video.paused) video.play().catch(() => {});
      } else {
        video.pause();
      }
    }
    if (document.hidden) stage.querySelectorAll('video').forEach(video => video.pause());
  }

  const observer = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) visibleVideos.add(target);
      else visibleVideos.delete(target);
    }
    syncVideos();
  });

  const buttonsByProject = new Map();
  let highlighted = null;
  function clearGroupHighlight() {
    if (highlighted) buttonsByProject.get(highlighted).forEach(b => b.classList.remove('is-in-group'));
    highlighted = null;
  }
  function setGroupHighlight(projectId) {
    clearGroupHighlight();
    highlighted = projectId;
    buttonsByProject.get(projectId).forEach(b => b.classList.add('is-in-group'));
  }
  // The project's caption, shown only on its first thumbnail (see .ov-cap).
  function groupCaption(project) {
    const cap = document.createElement('span'); cap.className = 'ov-cap';
    cap.append(...[...new Set([project.title, project.line1, project.line2].filter(Boolean))].map(text => {
      const line = document.createElement('span'); line.textContent = text; return line;
    }));
    return cap;
  }
  const buttons = sequence.map(({project, media: m}, index) => {
    const button = document.createElement('button'); button.className = 'jl-item';
    button.type = 'button';
    const isVideo = m.type === 'video';
    const mediaLabel = isVideo ? 'Play film' : `Open image ${project.media.indexOf(m) + 1}`;
    button.dataset.label = [mediaLabel, project.title].filter(Boolean).join(' · ');
    button.setAttribute('aria-label', button.dataset.label);
    button.dataset.w = m.dataW; button.dataset.h = m.dataH;
    const node = document.createElement(isVideo ? 'video' : 'img');
    if (isVideo) {
      node.muted = true;
      node.loop = true;
      node.playsInline = true;
      node.preload = 'none';
      if (m.thumb) node.poster = m.thumb;
      // srcはsetSingle()が表示モードに合わせて設定
      videos.add(node);
      observer.observe(node);
    } else {
      node.alt = ''; // srcはsetSingle()が表示モードに合わせて設定
      node.width = m.width;
      node.height = m.height;
      node.loading = 'lazy';
      node.decoding = 'async';
    }
    node.draggable = false;
    button.append(node);
    grid.append(button);
    if (!buttonsByProject.has(project.id)) {
      buttonsByProject.set(project.id, []);
      button.dataset.head = '1';
      button.append(groupCaption(project));
    }
    buttonsByProject.get(project.id).push(button);
    // Hovering highlights this button's whole project, not just itself. Moving the
    // pointer between two thumbnails of the same project fires mouseleave and
    // mouseenter back to back before the next paint, so nothing flickers in between.
    button.addEventListener('mouseenter', () => { if (fine() && !single) setGroupHighlight(project.id); });
    button.addEventListener('mouseleave', () => { if (fine()) clearGroupHighlight(); });
    button.addEventListener('click', e => {
      if (single) {
        if (isVideo) playFullscreen(index); else toggleCredit(index);
        return;
      }
      if (fine() || e.detail === 0 || selected === index) {
        selected = -1;
        clearGroupHighlight();
        openModal(index, e.detail === 0);
      } else {
        // Touch has no hover, so a first tap previews the project and a second tap
        // on the same item opens it (the `selected === index` case above).
        selected = index;
        setGroupHighlight(project.id);
      }
    });
    return button;
  });
  // A tap anywhere but a thumbnail ends the touch preview, so it can't get stuck.
  document.addEventListener('click', e => {
    if (selected < 0 || e.target.closest('.jl-item')) return;
    selected = -1;
    clearGroupHighlight();
  });

  // 1列表示：タップした動画を、端末標準の全画面プレーヤーで再生する（高画質の全編）
  function playFullscreen(index) {
    player?.dispatchEvent(new Event('closeplayer'));
    const { media } = sequence[index];
    const video = document.createElement('video');
    player = video;
    video.className = 'fullscreen-player';
    video.controls = true;
    video.muted = true; // 音はプレーヤーのスピーカーのボタンで出す
    if (media.thumb) video.poster = media.thumb;
    video.src = media.src;
    video.style.cssText = buttons[index].style.cssText;
    const end = () => {
      if (player !== video) return;
      player = null;
      video.pause(); video.removeAttribute('src'); video.load(); video.remove();
      syncVideos();
    };
    video.addEventListener('webkitendfullscreen', end);
    video.addEventListener('fullscreenchange', () => { if (document.fullscreenElement !== video) end(); });
    video.addEventListener('error', end);
    // 全画面にならない環境ではその場で再生し、再生が終わるか別の動画をタップすると元に戻る
    video.addEventListener('closeplayer', end);
    video.addEventListener('ended', () => { if (!document.fullscreenElement && !video.webkitDisplayingFullscreen) end(); });
    grid.append(video);
    syncVideos();
    // iPhoneはplaysinlineのない動画を再生すると、自動で全画面になる。iPadやAndroidは全画面を指定する
    video.requestFullscreen?.().catch(end);
    video.play().catch(() => { if (!document.fullscreenElement && !video.webkitDisplayingFullscreen) end(); });
  }

  // 1列表示：タップした写真を隠して同じ場所にキャプションを出す。もう一度タップで写真に戻る
  function toggleCredit(index, show = !buttons[index].classList.contains('is-credit')) {
    const button = buttons[index];
    if (show && !button.querySelector('.single-cap')) {
      const cap = document.createElement('span'); cap.className = 'single-cap';
      caption(cap, index);
      button.append(cap);
    }
    button.classList.toggle('is-credit', show);
    button.setAttribute('aria-pressed', String(show));
  }
  // 1列表示では大きい画像を使い、写真をタップしてもLightboxは開かない
  function setSingle(value) {
    single = value;
    selected = -1;
    clearGroupHighlight();
    if (single && active === modal) close();
    buttons.forEach((button, i) => {
      const { project, media } = sequence[i];
      toggleCredit(i, false);
      if (!single || media.type === 'video') button.removeAttribute('aria-pressed');
      button.setAttribute('aria-label', single && media.type !== 'video'
        ? [project.title, project.line1, project.line2].filter(Boolean).join(', ') : button.dataset.label);
      if (media.type === 'video') {
        // 一覧とスマホの1列表示は軽い動画。タブレットの1列表示は大きく出るので高画質（Lightboxも高画質）
        const video = button.querySelector('video');
        const videoSrc = single && innerWidth > 767 ? media.src : media.small || media.src;
        if (video.getAttribute('src') !== videoSrc) video.src = videoSrc;
        return;
      }
      const image = button.querySelector('img');
      // 1行2〜3点の並べ方は1枚が大きいので、横並びでも大きい画像を使う
      const src = single || largeRows ? media.full : media.thumb;
      // 読み込み済みの大きい画像は、サムネイル表示に戻ってもそのまま使う
      if (image.getAttribute('src') === src || (!single && image.naturalWidth)) return;
      image.src = src;
    });
  }

  let rendered = false;
  function render() {
    if (!sequence.length) return;
    const nextSingle = getComputedStyle(document.body).getPropertyValue('--single-column').trim() === '1';
    if (rendered && nextSingle === single) { layout(); return; }
    // 回転などで表示が切り替わっても、見ていた写真の位置を保つ
    // （Lightbox表示中はその写真、それ以外は画面の一番上に見えている写真）
    const anchor = active === modal ? buttons[current]
      : rendered && (active ? scrollY : window.scrollY) > 0
        ? buttons.find(button => button.getBoundingClientRect().bottom > 120) : null;
    setSingle(nextSingle);
    layout();
    rendered = true;
    syncVideos();
    if (!anchor) return;
    const offset = parseFloat(getComputedStyle($('overview')).paddingTop);
    const y = Math.max(0, anchor.getBoundingClientRect().top - document.body.getBoundingClientRect().top - offset);
    if (active) { scrollY = y; document.body.style.top = -y + 'px'; } else window.scrollTo(0, y);
  }
  function layout() {
    const width = grid.clientWidth;
    const mobile = innerWidth <= 767;
    // 2カラム表示の値はoverview-sidebar.cssで管理。未定義なら従来の値
    const css = getComputedStyle(document.body);
    const cssNumber = (name, fallback) => {
      const value = parseFloat(css.getPropertyValue(name));
      return Number.isNaN(value) ? fallback : value;
    };
    const spacing = cssNumber('--side-grid-gap', 12);
    const rowRatio = cssNumber('--side-row-ratio', 0);
    const options = {
      containerWidth: width,
      targetRowHeight: mobile ? Math.min(240, width / 2) : rowRatio ? width * rowRatio : 210,
      boxSpacing: spacing,
    };
    if (single) {
      const gap = cssNumber('--single-gap', 24);
      let y = 0;
      sequence.forEach(({ media }, i) => {
        const height = width * media.dataH / media.dataW;
        Object.assign(buttons[i].style, {
          position: 'absolute', left: '0px', top: y + 'px', width: width + 'px', height: height + 'px',
        });
        y += height + gap;
      });
      grid.style.height = (y - gap) + 'px';
      return;
    }
    const boxes = [];
    let top = 0;
    let photos = [];

    function placeRows(items) {
      if (!items.length) return;
      const result = window.justifiedLayout(items, options);
      boxes.push(...result.boxes.map(box => ({ ...box, top: box.top + top })));
      top += result.containerHeight + spacing;
    }

    // COVER・BEAUTY：1行を必ず2〜3点にする（基準は--cover-columns。1点だけ余る行は作らない）
    function placeLargeRows() {
      const items = sequence.map(({ media }) => ({ aspectRatio: media.dataW / media.dataH }));
      const columns = cssNumber('--cover-columns', 3);
      while (items.length) {
        const left = items.length;
        const count = left <= 3 ? left : left === 4 ? 2 : columns;
        const row = items.splice(0, count);
        const ratio = row.reduce((sum, item) => sum + item.aspectRatio, 0);
        options.targetRowHeight = (width - spacing * (count - 1)) / ratio;
        options.targetRowHeightTolerance = 0;
        placeRows(row);
      }
    }

    if (largeRows) placeLargeRows();
    else for (const { media } of sequence) {
      const aspectRatio = media.dataW / media.dataH;
      if (mobile && media.type === 'video') {
        placeRows(photos);
        photos = [];
        const height = width / aspectRatio;
        boxes.push({ left: 0, top, width, height });
        top += height + spacing;
      } else {
        photos.push({ aspectRatio });
      }
    }
    placeRows(photos);

    grid.style.height = (top - spacing) + 'px';
    boxes.forEach((box, i) => Object.assign(buttons[i].style, {
      position: 'absolute', left: box.left + 'px', top: box.top + 'px',
      width: box.width + 'px', height: box.height + 'px',
    }));
  }
  let resizeTimer;
  addEventListener('resize', () => { setMenu(false); clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });
  render();

  // 右上のメニュー（スマホ・タブレット縦）。Info表示中のアイコンは×になり、Infoを閉じる
  function syncToggle() {
    const open = menuOpen || active === info;
    navToggle.classList.toggle('is-open', open);
    navToggle.setAttribute('aria-expanded', String(menuOpen));
    navToggle.setAttribute('aria-label', active === info ? 'Close info' : menuOpen ? 'Close menu' : 'Menu');
  }
  function setMenu(open) {
    if (menuOpen === open) return;
    menuOpen = open;
    headerNav.classList.toggle('is-open', open);
    syncToggle();
  }
  navToggle.addEventListener('click', () => { if (active === info) close(); else setMenu(!menuOpen); });
  headerNav.addEventListener('click', () => setMenu(false));
  // メニューの外をタップしたら閉じるだけにして、下の写真は反応させない
  document.addEventListener('click', event => {
    if (!menuOpen || headerNav.contains(event.target) || navToggle.contains(event.target)) return;
    event.preventDefault(); event.stopPropagation();
    setMenu(false);
  }, true);
  addEventListener('scroll', () => setMenu(false), { passive: true });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menuOpen) return;
    setMenu(false); navToggle.focus();
  });

  function lock(panel) {
    returnFocus = document.activeElement; scrollY = window.scrollY; active = panel;
    Object.assign(document.body.style, {position:'fixed', top:-scrollY+'px', width:'100%'});
    // Infoはナビ・ヘッダーを残したまま表示するので、操作を止めるのはモーダルのときだけ
    $('overview').inert = true; headerNav.inert = panel === modal;
    panel.hidden = false;
    syncToggle();
    syncVideos();
  }
  function releaseVideo(node) {
    const video = node.querySelector('video');
    if (!video) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  function disposeAll() {
    activeAnimations.forEach(a => a.cancel()); activeAnimations = []; transitioning = false;
    [...stage.children].forEach(n => { releaseVideo(n); n.remove(); });
    liveNode = null;
  }
  function close() {
    if (!active) return;
    disposeAll(); active.hidden = true; active = null; current = -1; gesture = null;
    $('overview').inert = false; headerNav.inert = false;
    infoButton.setAttribute('aria-expanded', 'false');
    Object.assign(document.body.style, {position:'', top:'', width:''});
    syncToggle();
    window.scrollTo(0,scrollY); returnFocus?.focus({preventScroll:true});
    syncVideos();
  }
  // The Nanase player fits the control bar to the visible video frame.
  function createVideoNode(media) {
    const node = document.createElement('div');
    node.className = 'modal-media modal-video';

    const wrap = document.createElement('div');
    wrap.className = 'gm-video-wrap';
    wrap.style.setProperty('--ar', media.dataW / media.dataH);

    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.preload = 'auto';
    video.draggable = false;
    if (media.thumb) video.poster = media.thumb;

    const controls = document.createElement('div');
    controls.className = 'sv-controls';
    controls.innerHTML = `
      <div class="sv-progress">
        <div class="sv-progress__bar"></div>
        <input type="range" min="0" max="0" step="0.1" value="0" aria-label="Video progress" disabled>
      </div>
      <div class="sv-nav">
        <button type="button" class="sv-btn sv-btn--play">PLAY</button>
        <span class="sv-nav__right">
          <button type="button" class="sv-btn sv-btn--sound">SOUND ON</button>
          <button type="button" class="sv-btn sv-btn--fs">FULL</button>
        </span>
      </div>`;

    wrap.append(video, controls);
    node.append(wrap);
    bindVideoControls(video, controls);
    video.addEventListener('loadedmetadata', () => {
      if (node === liveNode && !document.hidden) video.play().catch(() => {});
    }, { once: true });
    video.src = media.src;
    return node;
  }

  function bindVideoControls(video, controls) {
    const progress = controls.querySelector('input');
    const bar = controls.querySelector('.sv-progress__bar');
    const play = controls.querySelector('.sv-btn--play');
    const sound = controls.querySelector('.sv-btn--sound');
    const fullscreen = controls.querySelector('.sv-btn--fs');

    function updateProgress() {
      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      progress.disabled = false;
      progress.max = duration;
      progress.value = video.currentTime;
      bar.style.width = `${video.currentTime / duration * 100}%`;
    }

    video.addEventListener('durationchange', updateProgress);
    video.addEventListener('timeupdate', updateProgress);
    progress.addEventListener('input', () => { video.currentTime = progress.valueAsNumber; });
    video.addEventListener('play', () => { play.textContent = 'PAUSE'; });
    video.addEventListener('pause', () => { play.textContent = 'PLAY'; });
    play.addEventListener('click', () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    });
    video.addEventListener('volumechange', () => {
      sound.textContent = video.muted ? 'SOUND ON' : 'SOUND OFF';
    });
    sound.addEventListener('click', () => {
      video.muted = !video.muted;
      if (!video.muted && video.paused) video.play().catch(() => {});
    });
    fullscreen.addEventListener('click', () => {
      if (video.requestFullscreen) video.requestFullscreen().catch(() => {});
      else video.webkitEnterFullscreen?.();
    });

    let hideTimer;
    function showControls() {
      clearTimeout(hideTimer);
      controls.classList.add('is-visible');
      hideTimer = setTimeout(() => controls.classList.remove('is-visible'), 2000);
    }
    video.addEventListener('click', event => {
      if ((fine() && event.pointerType !== 'touch') || transitioning) return;
      if (controls.classList.contains('is-visible')) {
        clearTimeout(hideTimer);
        controls.classList.remove('is-visible');
      } else showControls();
    });
    controls.addEventListener('pointerdown', () => clearTimeout(hideTimer));
    controls.addEventListener('pointerup', showControls);
    controls.addEventListener('pointercancel', showControls);
    video.addEventListener('emptied', () => clearTimeout(hideTimer));
  }

  function createNode(index) {
    const { project, media } = sequence[index];
    if (media.type === 'video') return createVideoNode(media);
    const image = document.createElement('img');
    image.className = 'modal-media';
    image.draggable = false;
    image.alt = media.alt || project.title;
    image.src = media.full;
    image.decoding = 'async';
    return image;
  }
  // Initial display (modal/first open): no previous node, so no slide - just place it.
  function settle(index) {
    disposeAll(); current = index;
    const node = createNode(index);
    stage.append(node); liveNode = node;
    caption($('modal-caption'), index);
    preloadNeighbors(index);
  }
  // Committed next/prev transition: outgoing and incoming coexist in `.stage` (both
  // absolutely positioned, see overview.css) and slide simultaneously in the same
  // horizontal direction - outgoing exits the side incoming enters from the opposite
  // side, so they read as one continuous strip rather than a cross-fade. direction:
  // +1 = Next (outgoing exits left, incoming enters from the right), -1 = Previous
  // (mirrored). Pure transform, no opacity, so the movement itself reads as the effect.
  function slide(nextIndex, direction) {
    if (transitioning) return false;
    const outgoing = liveNode;
    if (outgoing) {
      outgoing.querySelector('video')?.pause();
      if (outgoing.contains(document.activeElement)) $('modal-close').focus({ preventScroll: true });
      outgoing.inert = true;
    }
    const incoming = createNode(nextIndex);
    stage.append(incoming);
    current = nextIndex; liveNode = incoming;
    caption($('modal-caption'), nextIndex);
    preloadNeighbors(nextIndex);
    if (reduced()) { if (outgoing) { releaseVideo(outgoing); outgoing.remove(); } return true; }
    transitioning = true;
    incoming.style.willChange = 'transform';
    if (outgoing) outgoing.style.willChange = 'transform';
    // Continue from wherever a released swipe left the outgoing node (its inline
    // translateX from the drag), rather than resetting to 0 and losing the gesture's motion.
    const fromOut = outgoing ? (outgoing.style.transform || 'translateX(0%)') : null;
    const inAnim = incoming.animate(
      [{transform:`translateX(${direction * 100}%)`}, {transform:'translateX(0%)'}],
      {duration:SLIDE_MS, easing:SLIDE_EASING, fill:'forwards'}
    );
    const outAnim = outgoing ? outgoing.animate(
      [{transform:fromOut}, {transform:`translateX(${-direction * 100}%)`}],
      {duration:SLIDE_MS, easing:SLIDE_EASING, fill:'forwards'}
    ) : null;
    const animations = [inAnim, outAnim].filter(Boolean);
    activeAnimations = animations;
    Promise.all(animations.map(a => a.finished.catch(() => {}))).then(() => {
      if (activeAnimations !== animations) return;
      if (outgoing) { releaseVideo(outgoing); outgoing.remove(); }
      incoming.style.willChange = ''; incoming.style.transform = '';
      activeAnimations.forEach(a => a.cancel()); activeAnimations = [];
      transitioning = false;
    });
    return true;
  }
  // Shared next/prev step for keyboard, wheel and swipe: loops across the whole
  // portfolio-data.js sequence (all projects back-to-back), wrapping at the very
  // first/last media item rather than stopping or looping per-project. Locked out
  // entirely while a transition is already playing (see `transitioning`).
  function step(direction) {
    if (transitioning || current < 0) return false;
    let next = current + direction;
    if (next >= sequence.length) next = 0; else if (next < 0) next = sequence.length - 1;
    return slide(next, direction);
  }
  // Safari/WebKit resolves :focus-visible on a script-focused element as true even when
  // the interaction that triggered it was a mouse click on a different element (Chromium/
  // Firefox correctly infer the pointer origin and keep it false). So the visible ring on
  // an initial pointer-triggered open has to be suppressed explicitly, not left to :focus-visible.
  function focusInitial(el, viaKeyboard) {
    el.classList.toggle('no-ring', !viaKeyboard);
    el.focus({preventScroll:true});
  }
  // マウス・トラックパッドのクリックで送る。画面の左右35%が前／次、中央30%は何もしない。
  // タッチは対象外（スワイプと、余白のタップで閉じる動きはそのまま）
  const CLICK_ZONE = 0.35;    // 左右それぞれの幅（画面幅に対する割合）
  const CLOSE_GUARD = 44;     // Closeの文字のまわりで反応させない範囲（px）
  const CLICK_SLOP = 5;       // これ以上動かしたらドラッグとみなす（px）
  const OPEN_GUARD_MS = 400;  // サムネイルのダブルクリックで、開いた直後に送られるのを防ぐ
  let press = null, openedAt = 0;
  // -1＝前、1＝次、0＝何もしない
  function clickDirection(x, y, target) {
    if (target?.closest?.('#modal-close, .sv-controls')) return 0;
    const close = $('modal-close').getBoundingClientRect();
    if (x > close.left - CLOSE_GUARD && x < close.right + CLOSE_GUARD
      && y > close.top - CLOSE_GUARD && y < close.bottom + CLOSE_GUARD) return 0;
    const ratio = x / modal.clientWidth;
    return ratio < CLICK_ZONE ? -1 : ratio >= 1 - CLICK_ZONE ? 1 : 0;
  }
  function showDirection(direction) {
    modal.classList.toggle('is-prev', direction < 0);
    modal.classList.toggle('is-next', direction > 0);
  }
  addEventListener('pointerdown', e => {
    press = { mouse: e.pointerType === 'mouse', x: e.clientX, y: e.clientY, moved: false };
    if (active === modal) showDirection(press.mouse ? clickDirection(e.clientX, e.clientY, e.target) : 0);
  }, true);
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    if (press && e.buttons && Math.hypot(e.clientX - press.x, e.clientY - press.y) > CLICK_SLOP) press.moved = true;
    if (active === modal) showDirection(clickDirection(e.clientX, e.clientY, e.target));
  }, { capture: true, passive: true });
  // 続けてクリックしたときに、キャプションの文字が選択されないようにする
  modal.addEventListener('mousedown', e => {
    if (e.detail > 1 && !e.target.closest('.sv-controls')) e.preventDefault();
  });
  function openModal(index, viaKeyboard = false) {
    openedAt = performance.now();
    lock(modal); showDirection(!viaKeyboard && press?.mouse ? clickDirection(press.x, press.y) : 0); wheelSum = 0; wheelLast = 0; wheelCooldown = 0;
    settle(index); focusInitial($('modal-close'), viaKeyboard);
  }
  $('modal-close').addEventListener('click', close);
  // Background-tap close (touch only - a mouse click pages instead, see below). .modal-media is position:absolute;inset:0 - its own box
  // always equals the full .stage rect, by design: the two-node slide transition
  // (see slide() above) needs outgoing/incoming to occupy that exact same box so
  // their translateX animations cross over each other correctly. That means a click
  // anywhere in .stage - including the letterboxed margin object-fit:contain leaves
  // around a portrait/landscape image - lands on the <img>/<video> itself; e.target
  // is never `modal` or `stage` there, so an identity check alone can't tell "real
  // pixels" from "empty margin inside the same box." inContentRect() answers that
  // from the element's own live geometry (getBoundingClientRect + natural size), not
  // any fixed/hardcoded margin - it's what object-fit:contain itself computes
  // internally to place the image, just re-derived here so JS can test a point
  // against it. A click on modal-footer/modal-close is never even IMG or
  // VIDEO, so this block doesn't touch their existing behavior at all.
  function inContentRect(el, x, y) {
    const rect = el.getBoundingClientRect();
    const naturalW = el.naturalWidth;
    const naturalH = el.naturalHeight;
    if (!naturalW || !naturalH) return true; // size not known yet - treat as content, don't close under it
    const renderedW = Math.min(rect.width, rect.height * (naturalW / naturalH));
    const renderedH = renderedW * (naturalH / naturalW);
    const left = rect.left + (rect.width - renderedW) / 2, top = rect.top + (rect.height - renderedH) / 2;
    return x >= left && x <= left + renderedW && y >= top && y <= top + renderedH;
  }
  modal.addEventListener('click', e => {
    // マウスは左右の領域で送るだけ。閉じるのはCloseとEsc
    if (press?.mouse) {
      if (press.moved || performance.now() - openedAt < OPEN_GUARD_MS) return;
      const direction = clickDirection(e.clientX, e.clientY, e.target);
      if (direction) step(direction);
      return;
    }
    if (e.target === modal || e.target === stage || e.target.classList.contains('modal-video')) {
      close();
      return;
    }
    if (e.target.tagName === 'IMG' && !inContentRect(e.target, e.clientX, e.clientY)) close();
  });
  infoButton.addEventListener('click', event => {
    if (active === info) return;
    lock(info);
    // メニューから開いた場合、閉じたあとのフォーカスはアイコンへ（キーボード操作のみ）
    if (event.detail === 0 && getComputedStyle(navToggle).display !== 'none') returnFocus = navToggle;
    infoButton.setAttribute('aria-expanded', 'true');
    focusInitial(info, event.detail === 0);
  });
  // Info表示中のOVERVIEWは、再読み込みせずに元のスクロール位置の一覧へ戻る
  headerNav.querySelector('[aria-current="page"]').addEventListener('click', event => {
    if (active !== info || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    close();
  });
  info.addEventListener('click', event => {
    if (event.target === info) close();
  });
  document.addEventListener('visibilitychange', syncVideos);
  document.addEventListener('keydown', e => {
    if (!active) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (active === modal && !e.target.closest('.sv-controls') && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      // All four keys drive the same horizontal slide - Up/Left = Previous, Down/Right = Next.
      e.preventDefault();
      if (!e.repeat) { const d = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1; step(d); }
    }
    if (e.key === 'Tab') {
      const focusable = [...active.querySelectorAll('button, a[href], input:not(:disabled)')
        .filter(el => !el.closest('[inert]'))];
      focusable.forEach(el => el.classList.remove('no-ring'));
      const first = focusable[0], last = focusable.at(-1);
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  modal.addEventListener('wheel', e => {
    e.preventDefault(); const now = performance.now(), idle = now-wheelLast; wheelLast = now;
    // Require both a cooldown and an idle gap: one step per inertial wheel burst.
    if (now < wheelCooldown || (wheelCooldown && idle < 180)) return;
    if (idle > 180) { wheelSum = 0; wheelCooldown = 0; }
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
    wheelSum += delta;
    if (Math.abs(wheelSum) >= 60) {
      const d = Math.sign(wheelSum); step(d); wheelSum = 0; wheelCooldown = now+450;
    }
  }, {passive:false});
  stage.addEventListener('pointerdown', e => {
    // A transition already owns the two current nodes; a fresh drag can only
    // start once it has settled back down to a single liveNode.
    if (e.pointerType === 'mouse' || !e.isPrimary || transitioning) return;
    if (e.target.closest('.sv-controls')) return;
    gesture = {id:e.pointerId, x:e.clientX, y:e.clientY, dx:0};
    e.target.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', e => {
    if (!gesture || gesture.id !== e.pointerId) return;
    gesture.dx = e.clientX - gesture.x;
    if (liveNode) liveNode.style.transform = `translateX(${gesture.dx}px)`;
  });
  function endGesture(e, cancelled = false) {
    if (!gesture || gesture.id !== e.pointerId) return;
    const {dx,y} = gesture; gesture = null;
    // Left swipe (dx<0) = Next (+1); right swipe (dx>0) = Previous (-1).
    const d = dx < 0 ? 1 : -1;
    if (!cancelled && Math.abs(dx) > Math.max(40,stage.clientWidth*.12) && Math.abs(dx) > Math.abs(e.clientY-y) && step(d)) return;
    if (liveNode) liveNode.style.transform = '';
  }
  stage.addEventListener('pointerup', e => endGesture(e));
  stage.addEventListener('pointercancel', e => endGesture(e,true));
})();
