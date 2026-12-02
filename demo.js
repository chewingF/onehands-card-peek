(() => {
  'use strict';

  const canvas = document.querySelector('#table');
  const bend = document.querySelector('#bend');
  const bendValue = document.querySelector('#bend-value');
  const help = document.querySelector('#help');
  const view = document.querySelector('#view');
  const group = document.querySelector('#group');
  const reset = document.querySelector('#reset');
  const settings = document.querySelector('#settings');
  const tuning = document.querySelector('#tuning');
  const pinned = document.querySelector('#pinned');
  const stiffness = document.querySelector('#stiffness');
  const threshold = document.querySelector('#threshold');
  const lifted = document.querySelector('#lifted');
  const problem = document.querySelector('#problem');
  const selectors = [document.querySelector('#select-left'), document.querySelector('#select-right')];
  const hardnessNote = document.querySelector('#stiff-note');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const cards = window.PeekCards.createHand();
  const hands = cards.map((card, index) => ({
    card, index, name: selectors[index].textContent.trim(), state: 'closed',
    peel: 0, flip: 0, grip: null, layerLag: 0,
    targetPeel: 0, targetFlip: 0, targetGrip: null,
    bendVelocity: 0, angularVelocity: 0
  }));
  let selected = hands[0];
  let side = 0, targetSide = 0;
  let grouped = true, fromIndex = 0;
  // Horizontal travel runs from the original spread (0) through the stack (1)
  // to the opposite spread (2). Card identities change slots only at rest.
  let slidePosition = 1, finishingSwap = false;
  const dealDuration = .64;
  let dealProgress = reducedMotion.matches ? 1 : 0;
  let previousLoad = 0, freeBend = 0, freeSpeed = 0;
  let frame = 0, lastTime = 0;
  let renderer, artwork, pointer, holdTimer, keyboardHand;
  stiffness.min = window.PeekCards.hardnessRange.min;
  stiffness.max = window.PeekCards.hardnessRange.max;

  function cardsFlat() {
    return hands.every(hand => hand.peel === 0 && hand.targetPeel === 0 &&
      hand.flip === 0 && hand.targetFlip === 0 && hand.layerLag === 0);
  }

  function affected(hand) {
    return grouped ? hands : [hand];
  }

  function changeGrouping(join, source) {
    if (join) {
      fromIndex = source.index;
      for (const hand of hands) hand.grip = hand.targetGrip = renderer.defaultGrip;
    }
    grouped = join;
    resetFreeBend();
    updateStatus();
    repaint();
  }

  function reverseSlots() {
    hands.reverse();
    hands.forEach((hand, index) => {
      hand.index = index;
      hand.name = selectors[index].textContent.trim();
    });
  }

  function nearestLayout() {
    return slidePosition < .5 ? 0 : slidePosition > 1.5 ? 2 : 1;
  }

  function layoutReady() {
    return dealProgress === 1 && !finishingSwap && slidePosition === Number(grouped) &&
      pointer?.mode !== 'gather';
  }

  function updateStatus() {
    const bothOpen = hands.every(hand => hand.state === 'open');
    document.body.dataset.state = selected.state;
    document.body.dataset.allOpen = String(bothOpen);
    document.body.dataset.grouped = String(grouped);
    group.setAttribute('aria-pressed', String(grouped));
    group.textContent = grouped ? '分开' : '并牌';
    let message;
    if (dealProgress < 1) {
      message = '正在发牌。';
    } else if (finishingSwap) {
      message = '正在交换两张牌的位置。';
    } else if (bothOpen) {
      message = '左手牌是' + hands[0].card.label + '，右手牌是' + hands[1].card.label + '。';
    } else if (pointer?.mode === 'gather') {
      const layout = nearestLayout();
      if (layout === 2) message = '松手交换左右位置。';
      else if (layout === 1) message = '松手叠放，继续划过另一张牌可换位。';
      else message = '松手分开，拉回叠点再划过去可换位。';
    } else {
      const subject = grouped ? '两张牌' : selected.name;
      switch (selected.state) {
        case 'peeking': message = '松手扣回，继续向上推可翻开' + subject + '。'; break;
        case 'held': message = subject + '已停在这个角度，可切到侧面观察。'; break;
        case 'opening': message = '正在翻开' + subject + '。'; break;
        case 'open': message = selected.name + '是' + selected.card.label + '。'; break;
        default:
          if (grouped) message = '近边上捻一起看。向外划分牌，抓住露边划到另一侧可换位。';
          else if (hands.every(hand => hand.state === 'closed')) message = '近边上捻单看，轻点翻开。向内划可并牌，继续划过可换位。';
          else message = '从近边向上捻，松手扣回，轻点翻开。';
      }
    }
    if (help.textContent !== message) help.textContent = message;
    const revealed = hands.filter(hand => hand.state === 'open').map(hand => hand.name + '是' + hand.card.label);
    canvas.setAttribute('aria-label', [grouped ? '并拢的两张手牌' : '两张手牌', '当前选中' + selected.name, ...revealed].join('。'));
    bend.disabled = !canReveal(selected);
  }

  function controlValue(control) {
    const unit = control === threshold ? ' mm' : control === pinned ? '%' : '';
    const value = control.value + unit;
    document.getElementById(control.id + '-value').value = value;
    control.setAttribute('aria-valuetext', value);
  }

  function updateLifted() {
    if (!renderer || tuning.hidden) return;
    lifted.value = Math.round(100 * renderer.liftedFraction(selected.index, threshold.valueAsNumber)) + '%';
  }

  function updateBend() {
    const percent = Math.round(selected.peel * 100);
    if (bend.valueAsNumber !== percent) bend.valueAsNumber = percent;
    bendValue.value = selected.targetFlip ? '—' : percent + '%';
    bend.disabled = !canReveal(selected);
  }

  function select(hand) {
    if (hand !== selected) cancelInteraction();
    selected = hand;
    selectors.forEach((button, index) => button.setAttribute('aria-pressed', String(index === hand.index)));
    stiffness.valueAsNumber = hand.card.hardness;
    hardnessNote.textContent = hand.card.deck.name + ' · 数值越大越硬挺';
    controlValue(stiffness);
    updateStatus();
    updateBend();
    updateLifted();
  }

  function setState(hand, name) {
    if (hand.state === name) return;
    for (const item of affected(hand)) item.state = name;
    updateStatus();
  }

  function stepCard(hand, dt, spring) {
    if (hand.peel !== hand.targetPeel || hand.bendVelocity !== 0) {
      const damping = 1.4 * Math.sqrt(spring);
      const restoring = spring * (hand.targetPeel - hand.peel);
      const weight = hand.targetPeel === 0 ? 3.5 : 0;
      hand.bendVelocity += (restoring - damping * hand.bendVelocity - weight) * dt;
      hand.peel += hand.bendVelocity * dt;
      if (hand.peel <= 0 || hand.peel >= 1) {
        hand.peel = Math.max(0, Math.min(1, hand.peel));
        hand.bendVelocity = 0;
      } else if (Math.abs(hand.peel - hand.targetPeel) < .001 && Math.abs(hand.bendVelocity) < .02) {
        hand.peel = hand.targetPeel;
        hand.bendVelocity = 0;
      }
    }
    if (hand.flip !== hand.targetFlip || hand.angularVelocity !== 0) {
      const remaining = hand.targetFlip - hand.flip;
      hand.angularVelocity += (160 * remaining - 24 * hand.angularVelocity) * dt;
      hand.flip = Math.max(0, Math.min(1, hand.flip + hand.angularVelocity * dt));
      if (Math.abs(remaining) < .0008 && Math.abs(hand.angularVelocity) < .012) {
        hand.flip = hand.targetFlip;
        hand.angularVelocity = 0;
      }
    }
  }

  function renderPose() {
    renderer.render(hands, side, pinned.valueAsNumber / 100, Math.min(1, slidePosition), fromIndex, dealProgress,
      Math.max(0, slidePosition - 1));
    group.disabled = !layoutReady() || !cardsFlat();
    updateBend();
    updateLifted();
  }

  function advance(hand, dt, spring) {
    if (reducedMotion.matches) {
      hand.peel = hand.targetPeel;
      hand.flip = hand.targetFlip;
      hand.grip = hand.targetGrip;
      hand.bendVelocity = hand.angularVelocity = 0;
      return;
    }
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps; i++) stepCard(hand, dt / steps, spring);
    if (hand.grip !== hand.targetGrip) {
      const dx = hand.targetGrip.x - hand.grip.x, dz = hand.targetGrip.z - hand.grip.z;
      hand.grip = Math.hypot(dx, dz) < .004 ? hand.targetGrip :
        renderer.mixGrip(hand.grip, hand.targetGrip, 1 - Math.exp(-32 * dt));
    }
  }

  function packetLoad() {
    const {peel, flip} = hands[0];
    const remainingCurl = 1 - flip * flip * (3 - 2 * flip);
    // A full turnover is a quarter turn; the deepest peek curls about half a turn.
    return peel * remainingCurl * remainingCurl + .5 * flip;
  }

  function resetFreeBend() {
    previousLoad = freeBend = packetLoad();
    freeSpeed = 0;
    hands[0].layerLag = 0;
  }

  function advanceFreeBend(dt) {
    const follower = hands[0], load = packetLoad();
    const steps = Math.ceil(dt * 120), h = dt / steps;
    // Only the free part of the follower has inertia. The shorter span responds
    // faster than a whole card, and critical damping lets it settle without ringing.
    const spring = 4 * follower.card.hardness, damping = 2 * Math.sqrt(spring);
    for (let i = 1; i <= steps; i++) {
      const sample = previousLoad + (load - previousLoad) * (i / steps);
      freeSpeed += (spring * (sample - freeBend) - damping * freeSpeed) * h;
      freeBend += freeSpeed * h;
    }
    previousLoad = load;
    const difference = load - freeBend;
    if (Math.abs(difference) < .0004 && Math.abs(freeSpeed) < .008) {
      resetFreeBend();
    } else {
      // Bound differential travel smoothly even for a large jump of the slider.
      follower.layerLag = .18 * Math.tanh(difference / .18);
    }
  }

  function draw(time) {
    frame = 0;
    if (!renderer) return;
    const dt = Math.min(.064, Math.max(.001, (time - lastTime) / 1000));
    lastTime = time;
    if (dealProgress < 1) {
      dealProgress = reducedMotion.matches ? 1 : Math.min(1, dealProgress + dt / dealDuration);
      if (dealProgress === 1) updateStatus();
    }
    if (grouped) {
      // The fingers constrain both rims; the upper sheet's free area can lag.
      const [first, second] = hands;
      advance(first, dt, (first.card.hardness + second.card.hardness) / 2);
      second.peel = first.peel;
      second.flip = first.flip;
      second.grip = first.grip;
      second.bendVelocity = first.bendVelocity;
      second.angularVelocity = first.angularVelocity;
      if (reducedMotion.matches) resetFreeBend();
      else advanceFreeBend(dt);
    } else {
      for (const hand of hands) advance(hand, dt, hand.card.hardness);
    }
    for (const hand of hands) if (hand.flip === 1 && hand.targetFlip === 1) setState(hand, 'open');
    const delta = targetSide - side;
    side += reducedMotion.matches || Math.abs(delta) < .001 ? delta : delta * (1 - Math.exp(-13 * dt));
    const followGather = pointer?.mode !== 'gather';
    if (followGather) {
      const target = finishingSwap ? 2 : Number(grouped);
      const gap = target - slidePosition;
      slidePosition = reducedMotion.matches || Math.abs(gap) < .002 ? target :
        slidePosition + gap * (1 - Math.exp(-22 * dt));
      if (finishingSwap && slidePosition === 2) {
        const focusFollowsCard = document.activeElement === selectors[selected.index];
        reverseSlots();
        finishingSwap = false;
        slidePosition = 0;
        select(selected);
        if (focusFollowsCard) selectors[selected.index].focus();
      }
    }
    renderPose();
    if (dealProgress < 1 || freeSpeed || hands[0].layerLag || (followGather && (finishingSwap || slidePosition !== Number(grouped))) || side !== targetSide || hands.some(hand => hand.bendVelocity || hand.angularVelocity ||
        hand.peel !== hand.targetPeel || hand.flip !== hand.targetFlip || hand.grip !== hand.targetGrip)) {
      frame = requestAnimationFrame(draw);
    }
  }

  function repaint() {
    if (!frame && renderer) {
      lastTime = performance.now() - 16;
      frame = requestAnimationFrame(draw);
    }
  }

  function setPeel(hand, value, direct = false) {
    for (const item of affected(hand)) {
      item.targetPeel = Math.max(0, Math.min(1, value));
      if (direct) {
        item.peel = item.targetPeel;
        item.bendVelocity = 0;
      }
    }
    repaint();
  }

  function releasePointer() {
    clearTimeout(holdTimer);
    const id = pointer?.id;
    pointer = null;
    if (id !== undefined && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  }

  function closePeek(hand) {
    if (hand.targetFlip) return;
    setPeel(hand, 0);
    setState(hand, 'closed');
  }

  function cancelInteraction() {
    const pressed = pointer;
    releasePointer();
    if (pressed?.mode === 'peel') closePeek(pressed.hand);
    if (pressed?.mode === 'gather') {
      updateStatus();
      repaint();
    }
    if (keyboardHand) closePeek(keyboardHand);
    keyboardHand = null;
  }

  function canReveal(hand) {
    return Boolean(renderer && layoutReady() && !hand.targetFlip && hand.flip <= .002);
  }

  function flip(hand) {
    if (!canReveal(hand)) return;
    if (pointer?.hand === hand) releasePointer();
    if (keyboardHand === hand) keyboardHand = null;
    for (const item of affected(hand)) {
      item.targetGrip = item.grip;
      item.targetPeel = item.peel;
      item.targetFlip = 1;
    }
    setState(hand, 'opening');
    repaint();
  }

  function restart() {
    cancelInteraction();
    grouped = true;
    slidePosition = 1;
    finishingSwap = false;
    if (hands[0].card !== cards[0]) reverseSlots();
    fromIndex = 0;
    dealProgress = reducedMotion.matches ? 1 : 0;
    for (const hand of hands) {
      hand.peel = hand.targetPeel = hand.flip = hand.targetFlip = 0;
      hand.bendVelocity = hand.angularVelocity = 0;
      hand.grip = hand.targetGrip = renderer.defaultGrip;
      hand.state = 'closed';
    }
    resetFreeBend();
    delete canvas.dataset.hit;
    select(hands[0]);
    repaint();
  }

  function claimRim(press) {
    for (const item of affected(press.hand)) {
      item.targetGrip = press.grip;
      if (item.peel < .015) item.grip = press.grip;
    }
    press.base = press.hand.peel;
    setPeel(press.hand, press.base, true);
  }

  function beginSlide(press, direction) {
    // A stroke starting in the overlap draws the sheet on that side. Keep
    // that same sheet in hand if the player reverses through the stack.
    if (grouped && press.overlaps) press.hand = hands[direction < 0 ? 0 : 1];
    const index = press.hand.index;
    press.mode = 'gather';
    press.inward = index === 0 ? 1 : -1;
    fromIndex = index;
    const span = Math.max(24, renderer.gatherSpan(index));
    const cross = Math.max(24, renderer.crossSpan(index));
    const rect = canvas.getBoundingClientRect();
    const room = sign => Math.max(1, (sign > 0 ? rect.right - press.x : press.x - rect.left) - 8);
    if (grouped) {
      press.distance = Math.min(span, room(-press.inward));
      press.crossDistance = Math.min(cross, room(press.inward));
    } else {
      // Fit both legs of a continuous stroke inside the available touch area.
      const scale = Math.min(1, room(press.inward) / (span + cross));
      press.distance = span * scale;
      press.crossDistance = cross * scale;
    }
    updateStatus();
  }

  canvas.addEventListener('pointerdown', event => {
    if (!renderer || !layoutReady() || pointer || !event.isPrimary || event.button !== 0) return;
    const hit = renderer.hitTest(event.clientX, event.clientY);
    if (!hit) return;
    event.preventDefault();
    canvas.dataset.pointerFocus = '';
    canvas.focus({preventScroll: true});
    if (keyboardHand) cancelInteraction();
    const hand = hands[hit.index];
    select(hand);
    if (!canReveal(hand)) return;
    canvas.setPointerCapture(event.pointerId);
    pointer = {
      id: event.pointerId, hand, grip: hit.grip, x: event.clientX, y: event.clientY,
      mode: 'pending', moved: false, held: false, base: hand.peel, distance: 0,
      maySlide: cardsFlat(), overlaps: hit.overlaps,
      touch: event.pointerType === 'touch'
    };
    holdTimer = setTimeout(() => {
      if (!pointer || pointer.moved) return;
      pointer.held = true;
      if (!pointer.grip) return;
      pointer.mode = 'peel';
      claimRim(pointer);
      setState(hand, 'peeking');
      setPeel(hand, Math.max(.68, pointer.base));
    }, 300);
  });

  function track(event) {
    const dx = event.clientX - pointer.x;
    const rise = pointer.y - event.clientY;
    if (!pointer.moved && Math.hypot(dx, rise) < (pointer.touch ? 8 : 5)) return;
    clearTimeout(holdTimer);
    if (!pointer.moved && pointer.held) pointer.base = pointer.hand.peel;
    pointer.moved = true;
    const hand = pointer.hand;
    // Lock an axis once it dominates. Diagonal jitter consumes the tap but
    // leaves the direction undecided until the player commits to a gesture.
    if (pointer.mode === 'pending') {
      if (Math.abs(dx) > 1.3 * Math.abs(rise)) {
        if (!pointer.maySlide) {
          pointer.mode = 'ignore';
          return;
        }
        beginSlide(pointer, Math.sign(dx));
      } else if (Math.abs(rise) > 1.3 * Math.abs(dx)) {
        if (!pointer.grip || (rise <= 0 && hand.peel === 0)) {
          pointer.mode = 'ignore';
          return;
        }
        pointer.mode = 'peel';
        claimRim(pointer);
      }
    }
    if (pointer.mode === 'gather') {
      const pastStack = pointer.inward * dx - (grouped ? 0 : pointer.distance);
      const oldLayout = nearestLayout();
      slidePosition = 1 + Math.max(-1, Math.min(1,
        pastStack / (pastStack > 0 ? pointer.crossDistance : pointer.distance)));
      if (nearestLayout() !== oldLayout) updateStatus();
      repaint();
      return;
    }
    if (pointer.mode !== 'peel') return;
    if (!pointer.distance) {
      const span = renderer.dragSpan(hand.index, pointer.grip, pinned.valueAsNumber / 100, Number(grouped));
      pointer.distance = Math.min(Math.max(32, pointer.y - 12), 320, Math.max(pointer.touch ? 64 : 48, span));
    }
    const next = pointer.base + rise / pointer.distance;
    setState(hand, 'peeking');
    setPeel(hand, next, true);
    if (next >= 1 && rise > 5) flip(hand);
  }

  canvas.addEventListener('pointermove', event => {
    if (pointer && event.pointerId === pointer.id) track(event);
    else if (!pointer && renderer && event.pointerType === 'mouse') {
      const hit = renderer.hitTest(event.clientX, event.clientY);
      canvas.dataset.hit = hit && canReveal(hands[hit.index]) ? (hit.grip ? 'grip' : 'tap') : '';
    }
  });
  canvas.addEventListener('pointerup', event => {
    if (pointer?.id !== event.pointerId) return;
    track(event);
    if (!pointer) return;
    const released = pointer;
    releasePointer();
    if (released.mode === 'gather') {
      const destination = nearestLayout();
      finishingSwap = destination === 2;
      changeGrouping(destination === 1, released.hand);
      select(released.hand);
    } else if (!released.moved && !released.held) {
      if (released.grip) claimRim(released);
      flip(released.hand);
    } else if (released.mode === 'peel') closePeek(released.hand);
  });
  for (const type of ['lostpointercapture', 'pointercancel']) {
    canvas.addEventListener(type, event => { if (event.pointerId === pointer?.id) cancelInteraction(); });
  }
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('click', event => { if (event.detail === 0) flip(selected); });

  function selectByKey(event) {
    if (!renderer || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return false;
    event.preventDefault();
    const slot = event.key === 'ArrowLeft' ? 0 : 1;
    if (event.shiftKey) {
      if (!event.repeat && !pointer && !keyboardHand && slot !== selected.index && layoutReady() && cardsFlat()) {
        fromIndex = selected.index;
        finishingSwap = true;
        changeGrouping(false, selected);
      }
    } else select(hands[slot]);
    return true;
  }
  selectors.forEach((button, index) => {
    button.addEventListener('click', () => select(hands[index]));
    button.addEventListener('keydown', event => {
      if (selectByKey(event)) selectors[selected.index].focus();
    });
  });
  canvas.addEventListener('keydown', event => {
    if (selectByKey(event) || pointer || !canReveal(selected)) return;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (event.repeat) return;
      keyboardHand = selected;
      setState(selected, 'peeking');
      setPeel(selected, .76);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      flip(selected);
    }
  });
  canvas.addEventListener('keyup', event => {
    if (keyboardHand && event.key === 'ArrowUp') {
      closePeek(keyboardHand);
      keyboardHand = null;
    }
  });
  canvas.addEventListener('blur', cancelInteraction);
  window.addEventListener('blur', cancelInteraction);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelInteraction(); });
  document.addEventListener('keydown', event => {
    delete canvas.dataset.pointerFocus;
    if (!renderer || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!event.repeat && event.key.toLowerCase() === 'r') restart();
    if (event.key === 'Escape') cancelInteraction();
  });

  bend.addEventListener('input', () => {
    if (!canReveal(selected)) return;
    setPeel(selected, bend.valueAsNumber / 100, true);
    setState(selected, selected.targetPeel ? 'held' : 'closed');
  });
  group.addEventListener('click', () => {
    if (!renderer || !layoutReady() || !cardsFlat()) return;
    cancelInteraction();
    changeGrouping(!grouped, selected);
  });
  settings.addEventListener('click', () => {
    tuning.hidden = !tuning.hidden;
    settings.setAttribute('aria-expanded', String(!tuning.hidden));
    repaint();
  });
  for (const control of [pinned, stiffness, threshold]) {
    control.addEventListener('input', () => {
      if (control === stiffness) selected.card.hardness = control.valueAsNumber;
      controlValue(control);
      if (control === threshold) updateLifted();
      else repaint();
    });
  }
  controlValue(pinned);
  controlValue(threshold);
  reset.addEventListener('click', restart);
  view.addEventListener('click', () => {
    targetSide = 1 - targetSide;
    view.setAttribute('aria-pressed', String(Boolean(targetSide)));
    view.textContent = targetSide ? '玩家视角' : '侧面看';
    repaint();
  });

  const controls = [view, group, reset, settings, pinned, stiffness, threshold, ...selectors];
  function unavailable(text) {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    renderer = null;
    problem.textContent = text;
    problem.hidden = false;
    for (const control of controls) control.disabled = true;
    bend.disabled = true;
    canvas.tabIndex = -1;
  }
  function setSkin(skin) {
    const next = window.PeekTextures.createArtwork(cards, skin);
    if (renderer) renderer.setArtwork(next);
    artwork = next;
    repaint();
  }

  function init() {
    try {
      if (!artwork) {
        artwork = window.PeekTextures.createArtwork(cards);
        document.documentElement.style.setProperty('--felt', 'url(' + window.PeekTextures.felt().toDataURL() + ')');
      }
      renderer = window.CardPeekRenderer.create(canvas, artwork, cards);
      for (const hand of hands) {
        if (!hand.grip) hand.grip = hand.targetGrip = renderer.defaultGrip;
      }
      problem.hidden = true;
      for (const control of controls) control.disabled = false;
      canvas.tabIndex = 0;
      renderPose();
      select(selected);
      repaint();
    } catch (error) {
      console.error(error);
      unavailable('3D 牌桌未能启动。请用启用图形加速的浏览器打开此页。');
    }
  }
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    cancelInteraction();
    resetFreeBend();
    unavailable('图形上下文暂时中断，正在等待浏览器恢复。');
  });
  canvas.addEventListener('webglcontextrestored', init);
  new ResizeObserver(repaint).observe(canvas);
  window.PeekDemo = Object.freeze({setSkin});
  init();
})();
