// ================================================================
// SPECTRUM CARD LISTS
// ================================================================
// Built-in lists come from js/cards.js; lists the players make are saved on this device.
const LISTS_KEY = 'wavelength:lists';
const CARD_LISTS = (window.WL_LISTS || []).map(l => ({ name: l.name, builtin: true, cards: l.cards }));
// Which lists are selected for the game + which are expanded in the Cards sheet
let selectedListIndices = new Set(CARD_LISTS.map((_, i) => i));
let expandedListIndices = new Set();
loadSavedLists();

function loadSavedLists() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(LISTS_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || typeof saved !== 'object') return;
    const clean = (s) => String(s == null ? '' : s).trim().slice(0, 30);
    (Array.isArray(saved.custom) ? saved.custom : []).slice(0, 50).forEach(l => {
        if (!l || typeof l !== 'object') return;
        const cards = (Array.isArray(l.cards) ? l.cards : []).slice(0, 500)
            .map(c => ({ left: clean(c && c.left), right: clean(c && c.right) })).filter(c => c.left && c.right);
        const name = clean(l.name).slice(0, 30);
        if (name) CARD_LISTS.push({ name, builtin: false, cards });
    });
    if (Array.isArray(saved.off)) {
        // 'off' holds the names of lists the players unticked, so new built-in lists start ticked
        const off = new Set(saved.off.map(String));
        selectedListIndices = new Set(CARD_LISTS.map((l, i) => i).filter(i => !off.has(CARD_LISTS[i].name)));
    }
}
function saveLists() {
    const data = {
        custom: CARD_LISTS.filter(l => !l.builtin).map(l => ({ name: l.name, cards: l.cards })),
        off: CARD_LISTS.filter((l, i) => !selectedListIndices.has(i)).map(l => l.name),
    };
    try { localStorage.setItem(LISTS_KEY, JSON.stringify(data)); } catch (e) { /* storage blocked: lists last until the tab closes */ }
}

// Active card pool — built from selected lists at game start
let SPECTRUM_CARDS = [];

// Game options from Settings, saved on the device: co-op mode and the guess timer (seconds, 0 = off)
const OPTS_KEY = 'wavelength:opts';
const TIMER_CHOICES = [0, 30, 60, 90];
const opts = { coop: false, timer: 0 };
try {
    const o = JSON.parse(localStorage.getItem(OPTS_KEY) || 'null');
    if (o && typeof o === 'object') {
        opts.coop = o.coop === true;
        opts.timer = TIMER_CHOICES.includes(o.timer) ? o.timer : 0;
    }
} catch (e) { /* storage blocked: defaults */ }
function saveOpts() { try { localStorage.setItem(OPTS_KEY, JSON.stringify(opts)); } catch (e) { /* not saved */ } }
// Co-op is one phone only: an online room always plays the normal two-team game
function isCoop() { return !!gameState.coop && gameState.mode !== 'online'; }

// ================================================================
// GAME STATE
// ================================================================
const GamePhase = {
    MENU: 'MENU',
    PSYCHIC_PREP: 'PSYCHIC_PREP',
    CLUE_ENTRY: 'CLUE_ENTRY',
    GUESS_PHASE: 'GUESS_PHASE',
    COUNTER_GUESS: 'COUNTER_GUESS',
    REVEAL: 'REVEAL',
    GAME_OVER: 'GAME_OVER'
};

const gameState = {
    phase: GamePhase.MENU,
    targetScore: 10,
    teams: [
        { name: 'Team 1', score: 0, color: '#00d9ff', players: [], hinterIndex: 0 },
        { name: 'Team 2', score: 0, color: '#ff6b6b', players: [], hinterIndex: 0 }
    ],
    activeTeamIndex: 0,
    roundNumber: 1,
    round: {
        spectrumCard: null,
        targetAngle: 90,
        hinterName: '',
        clue: '',
        guessAngle: 90,
        counterGuess: null,
        pointsAwarded: null,
        revealed: false
    },
    usedCardIndices: [],
    roundHistory: []
};

// ================================================================
// DIAL GEOMETRY & INTERACTION STATE
// ================================================================
const dialGeo = { cx: 0, cy: 0, radius: 0 };
let isDragging = false;

// 20 sections on the dial, each 9°. Target = 5 sections wide.
// Each scoring tier is 1 section wide (9°) from the center outward.
const SECTION_DEG = 9;
const ZONE_BULLSEYE = SECTION_DEG * 0.5;  // ±4.5° = 1 section centered
const ZONE_CLOSE = SECTION_DEG * 1.5;     // ±13.5° = extends 1 more section each side
const ZONE_NEAR = SECTION_DEG * 2.5;      // ±22.5° = extends 1 more section each side

let revealAnim = { active: false, startTime: 0, duration: 1200 };
let scorePopups = [];

// Counter guess interaction state
let counterHoverSide = null;    // null | 'LEFT' | 'RIGHT'
let counterSelectedSide = null; // null | 'LEFT' | 'RIGHT'

// ================================================================
// MENU: PLAYER MANAGEMENT
// ================================================================
function addPlayer(listId) {
    const list = document.getElementById(listId);
    const row = document.createElement('div');
    row.className = 'player-row';
    row.innerHTML = '<input type="text" placeholder="Player name" maxlength="20" /><button class="btn-remove-player" aria-label="Remove player" onclick="removePlayer(this)">&times;</button>';
    list.appendChild(row);
    row.querySelector('input').focus();
}

function removePlayer(btn) {
    const row = btn.parentElement;
    const list = row.parentElement;
    if (list.querySelectorAll('.player-row').length <= 2) return;
    row.remove();
}

// Names, list names and card text are typed by players; escape them before putting them in innerHTML
function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// The last game's team names, players and "Play to" come back next time (saved when a game starts)
const SETUP_KEY = 'wavelength:setup';
function saveSetup() {
    const team = (n) => ({
        name: document.getElementById(`team${n}NameInput`).value.trim(),
        players: [...document.querySelectorAll(`#team${n}Players .player-row input`)].map(i => i.value.trim()),
    });
    try { localStorage.setItem(SETUP_KEY, JSON.stringify({ teams: [team(1), team(2)], to: document.getElementById('targetScoreSelect').value })); } catch (e) { /* not saved */ }
}
function restoreSetup() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(SETUP_KEY) || 'null'); } catch (e) { s = null; }
    if (!s || !Array.isArray(s.teams)) return;
    s.teams.slice(0, 2).forEach((t, i) => {
        if (!t || typeof t !== 'object') return;
        const n = i + 1;
        if (typeof t.name === 'string' && t.name) document.getElementById(`team${n}NameInput`).value = t.name.slice(0, 20);
        const names = (Array.isArray(t.players) ? t.players : []).slice(0, 12).map(p => String(p == null ? '' : p).slice(0, 20));
        while (names.length < 2) names.push('');
        const list = document.getElementById(`team${n}Players`);
        list.querySelectorAll('.player-row').forEach(r => r.remove());
        names.forEach(name => {
            const row = document.createElement('div');
            row.className = 'player-row';
            row.innerHTML = '<input type="text" placeholder="Player name" maxlength="20" /><button class="btn-remove-player" aria-label="Remove player" onclick="removePlayer(this)">&times;</button>';
            row.querySelector('input').value = name; // value, never innerHTML: names are typed by players
            list.appendChild(row);
        });
    });
    const sel = document.getElementById('targetScoreSelect');
    if ([...sel.options].some(o => o.value === String(s.to))) sel.value = String(s.to);
}

function getPlayersFromList(listId) {
    const inputs = document.getElementById(listId).querySelectorAll('.player-row input');
    const names = [];
    inputs.forEach((input, i) => {
        names.push(input.value.trim() || `Player ${i + 1}`);
    });
    return names;
}

// ================================================================
// MENU: SPECTRUM CARD LIST MANAGER
// ================================================================
function renderCardManager() {
    const container = document.getElementById('cardListsContainer');
    let html = '';
    CARD_LISTS.forEach((list, li) => {
        const checked = selectedListIndices.has(li) ? 'checked' : '';
        const expanded = expandedListIndices.has(li);
        html += `<div class="card-list-row">`;
        html += `<div class="card-list-header" onclick="toggleListExpand(${li})">`;
        html += `<input type="checkbox" ${checked} aria-label="Use ${escapeHtml(list.name)} list" onclick="event.stopPropagation(); toggleListSelection(${li})" />`;
        html += `<span class="list-name${list.builtin ? ' builtin' : ''}">${escapeHtml(list.name)}</span>`;
        html += `<span class="list-count">(${list.cards.length})</span>`;
        html += `<span class="list-expand${expanded ? ' open' : ''}">&#9660;</span>`;
        if (!list.builtin) {
            html += `<button class="btn-delete-list" onclick="event.stopPropagation(); deleteList(${li})" title="Delete list">&times;</button>`;
        }
        html += `</div>`;
        html += `<div class="card-list-cards${expanded ? ' open' : ''}">`;
        if (!list.builtin) {
            html += `<div class="card-add-row">`;
            html += `<input type="text" id="addLeft_${li}" placeholder="Left (e.g. Hot)" maxlength="30" onkeydown="if(event.key==='Enter')addCardToList(${li})" />`;
            html += `<span class="arrow-label">&harr;</span>`;
            html += `<input type="text" id="addRight_${li}" placeholder="Right (e.g. Cold)" maxlength="30" onkeydown="if(event.key==='Enter')addCardToList(${li})" />`;
            html += `<button class="btn-add-card" onclick="addCardToList(${li})">+ Add</button>`;
            html += `</div>`;
        }
        html += `<div class="card-chips">`;
        list.cards.forEach((card, ci) => {
            html += `<div class="card-chip">`;
            html += `${escapeHtml(card.left)} <span class="chip-arrow">&harr;</span> ${escapeHtml(card.right)}`;
            if (!list.builtin) {
                html += `<button class="chip-remove" onclick="removeCardFromList(${li},${ci})" title="Remove">&times;</button>`;
            }
            html += `</div>`;
        });
        html += `</div></div></div>`;
    });
    container.innerHTML = html;
    updateCardsButton();
    saveLists(); // every change to the lists ends in a re-render, so this saves them all
}

function toggleListSelection(li) {
    if (selectedListIndices.has(li)) {
        selectedListIndices.delete(li);
    } else {
        selectedListIndices.add(li);
    }
    renderCardManager();
}

function toggleListExpand(li) {
    if (expandedListIndices.has(li)) {
        expandedListIndices.delete(li);
    } else {
        expandedListIndices.add(li);
    }
    renderCardManager();
}

// In-page replacement for the browser prompt(): resolves to the typed text, or null on Cancel/Escape/backdrop
function appPrompt(msg, defaultValue = '') {
    return new Promise(resolve => {
        const backdrop = document.createElement('div');
        backdrop.className = 'app-dialog-backdrop';
        backdrop.innerHTML = '<div class="app-dialog" role="dialog" aria-modal="true">' +
            '<div class="app-dialog-msg"></div>' +
            '<input type="text" autocomplete="off" />' +
            '<div class="app-dialog-buttons">' +
            '<button class="btn btn-dialog-cancel" type="button">Cancel</button>' +
            '<button class="btn btn-primary" type="button">OK</button>' +
            '</div></div>';
        const msgEl = backdrop.querySelector('.app-dialog-msg');
        const input = backdrop.querySelector('input');
        const [cancelBtn, okBtn] = backdrop.querySelectorAll('button');
        msgEl.textContent = msg;
        input.setAttribute('aria-label', msg);
        input.value = defaultValue;
        const close = (result) => {
            document.removeEventListener('keydown', onKey, true);
            backdrop.remove();
            resolve(result);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); close(null); }
            else if (e.key === 'Enter') { e.preventDefault(); close(input.value); }
        };
        document.addEventListener('keydown', onKey, true);
        cancelBtn.addEventListener('click', () => close(null));
        okBtn.addEventListener('click', () => close(input.value));
        backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(null); });
        document.body.appendChild(backdrop);
        input.focus();
        input.select();
    });
}

async function showNewListInput() {
    const name = await appPrompt('New list name:');
    if (!name || !name.trim()) return;
    CARD_LISTS.push({ name: name.trim(), builtin: false, cards: [] });
    const newIndex = CARD_LISTS.length - 1;
    selectedListIndices.add(newIndex);
    expandedListIndices.add(newIndex);
    renderCardManager();
}

function deleteList(li) {
    if (CARD_LISTS[li].builtin) return;
    CARD_LISTS.splice(li, 1);
    // Rebuild index sets since indices shifted
    const rebuildSet = (s) => {
        const n = new Set();
        s.forEach(i => { if (i < li) n.add(i); else if (i > li) n.add(i - 1); });
        return n;
    };
    selectedListIndices = rebuildSet(selectedListIndices);
    expandedListIndices = rebuildSet(expandedListIndices);
    renderCardManager();
}

function addCardToList(li) {
    const leftInput = document.getElementById(`addLeft_${li}`);
    const rightInput = document.getElementById(`addRight_${li}`);
    const left = leftInput.value.trim();
    const right = rightInput.value.trim();
    if (!left || !right) return;
    CARD_LISTS[li].cards.push({ left, right });
    renderCardManager();
    // Re-focus the left input after re-render
    setTimeout(() => {
        const el = document.getElementById(`addLeft_${li}`);
        if (el) el.focus();
    }, 0);
}

function removeCardFromList(li, ci) {
    CARD_LISTS[li].cards.splice(ci, 1);
    renderCardManager();
}

// ================================================================
// CANVAS RENDERING
// ================================================================
function gameAngleToCanvas(gameDeg) {
    return Math.PI * (1 + gameDeg / 180);
}

function getAngleFromMouse(mx, my) {
    const dx = mx - dialGeo.cx;
    const dy = dialGeo.cy - my;
    let angle = Math.atan2(dy, dx);
    if (angle < 0) angle = dx < 0 ? Math.PI : 0;
    angle = Math.max(0, Math.min(Math.PI, angle));
    return 180 - (angle * 180 / Math.PI);
}

function drawDialBackground(ctx, cx, cy, r) {
    // The device: a dark plastic rim around a cream face, lit from above
    const rim = Math.max(6, r * 0.045);
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    const body = ctx.createLinearGradient(0, cy - r - rim, 0, cy + rim);
    body.addColorStop(0, '#3a4266');
    body.addColorStop(1, '#141830');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(cx, cy, r + rim, Math.PI, 0, false);
    ctx.lineTo(cx + r + rim, cy + rim * 0.6);
    ctx.lineTo(cx - r - rim, cy + rim * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const face = ctx.createRadialGradient(cx, cy - r * 0.55, r * 0.1, cx, cy, r * 1.05);
    face.addColorStop(0, '#fbf8f0');
    face.addColorStop(1, '#e6dfcd');
    ctx.fillStyle = face;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r, gameAngleToCanvas(0), gameAngleToCanvas(180), false);
    ctx.closePath();
    ctx.fill();

    // 19 tick marks creating 20 sections (every 9°)
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 20; i++) {
        const deg = i * 9;
        const rad = gameAngleToCanvas(deg);
        const inner = r * 0.90;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * inner, cy + Math.sin(rad) * inner);
        ctx.lineTo(cx + Math.cos(rad) * r, cy + Math.sin(rad) * r);
        ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, gameAngleToCanvas(0), gameAngleToCanvas(180), false);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.2)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.stroke();
}

function drawTargetZone(ctx, cx, cy, r, targetAngle, alpha) {
    if (alpha <= 0) return;

    const zones = [
        { halfWidth: ZONE_NEAR,     fillColor: `rgba(255, 200, 0, ${0.55 * alpha})`,   borderColor: `rgba(200, 160, 0, ${0.6 * alpha})`,   pts: 2 },
        { halfWidth: ZONE_CLOSE,    fillColor: `rgba(220, 50, 50, ${0.6 * alpha})`,     borderColor: `rgba(180, 30, 30, ${0.7 * alpha})`,    pts: 3 },
        { halfWidth: ZONE_BULLSEYE, fillColor: `rgba(50, 100, 240, ${0.7 * alpha})`,    borderColor: `rgba(30, 70, 200, ${0.8 * alpha})`,    pts: 4 },
    ];

    zones.forEach(zone => {
        const startDeg = Math.max(0, targetAngle - zone.halfWidth);
        const endDeg = Math.min(180, targetAngle + zone.halfWidth);
        ctx.fillStyle = zone.fillColor;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, gameAngleToCanvas(startDeg), gameAngleToCanvas(endDeg), false);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = zone.borderColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, gameAngleToCanvas(startDeg), gameAngleToCanvas(endDeg), false);
        ctx.stroke();
    });

    if (alpha > 0.4) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const labelR = r * 0.55;

        const label2Offset = (ZONE_NEAR + ZONE_CLOSE) / 2;
        [targetAngle - label2Offset, targetAngle + label2Offset].forEach(deg => {
            const clamped = Math.max(2, Math.min(178, deg));
            const rad = gameAngleToCanvas(clamped);
            ctx.font = `bold ${Math.round(r * 0.09)}px 'Segoe UI'`;
            ctx.fillStyle = `rgba(120, 90, 0, ${0.9 * alpha})`;
            ctx.fillText('2', cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
        });

        const label3Offset = (ZONE_CLOSE + ZONE_BULLSEYE) / 2;
        [targetAngle - label3Offset, targetAngle + label3Offset].forEach(deg => {
            const clamped = Math.max(2, Math.min(178, deg));
            const rad = gameAngleToCanvas(clamped);
            ctx.font = `bold ${Math.round(r * 0.09)}px 'Segoe UI'`;
            ctx.fillStyle = `rgba(255, 255, 255, ${0.95 * alpha})`;
            ctx.fillText('3', cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
        });

        const centerRad = gameAngleToCanvas(Math.max(2, Math.min(178, targetAngle)));
        ctx.font = `bold ${Math.round(r * 0.11)}px 'Segoe UI'`;
        ctx.fillStyle = `rgba(255, 255, 255, ${0.95 * alpha})`;
        ctx.fillText('4', cx + Math.cos(centerRad) * labelR, cy + Math.sin(centerRad) * labelR);
    }

    if (alpha > 0.5) {
        const centerRad = gameAngleToCanvas(targetAngle);
        ctx.strokeStyle = `rgba(30, 70, 200, ${0.8 * alpha})`;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        // two pieces, with a gap where the "4" sits, so the line never runs through it
        const c = Math.cos(centerRad), s = Math.sin(centerRad), gapIn = r * 0.48, gapOut = r * 0.62;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + c * gapIn, cy + s * gapIn);
        ctx.moveTo(cx + c * gapOut, cy + s * gapOut);
        ctx.lineTo(cx + c * r, cy + s * r);
        ctx.stroke();
        ctx.setLineDash([]);
    }
}

// The centre knob: drawn last so the needle and the shutter both pivot under it
function drawKnob(ctx, cx, cy, r) {
    const k = Math.max(12, r * 0.08);
    const g = ctx.createRadialGradient(cx - k * 0.35, cy - k * 0.4, k * 0.1, cx, cy, k);
    g.addColorStop(0, '#5a6496');
    g.addColorStop(1, '#141830');
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, k, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, k - 1, 0, Math.PI * 2);
    ctx.stroke();
}

function drawPointer(ctx, cx, cy, r, angle) {
    // A tapered red needle with a round grip at the tip
    const rad = gameAngleToCanvas(angle);
    const ux = Math.cos(rad), uy = Math.sin(rad);
    const px = -uy, py = ux;
    const base = Math.max(4, r * 0.022);
    const tipX = cx + ux * r * 0.97, tipY = cy + uy * r * 0.97;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#d93a32';
    ctx.beginPath();
    ctx.moveTo(cx + px * base, cy + py * base);
    ctx.lineTo(tipX + px * 1.2, tipY + py * 1.2);
    ctx.lineTo(tipX - px * 1.2, tipY - py * 1.2);
    ctx.lineTo(cx - px * base, cy - py * base);
    ctx.closePath();
    ctx.fill();
    const grip = Math.max(8, r * 0.045);
    ctx.beginPath();
    ctx.arc(tipX, tipY, grip, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(tipX, tipY, grip * 0.42, 0, Math.PI * 2);
    ctx.fill();
}

function drawCounterHighlight(ctx, cx, cy, r, guessAngle, side, isSelected, isHover) {
    let startDeg, endDeg;
    if (side === 'LEFT') {
        startDeg = 0;
        endDeg = guessAngle;
    } else {
        startDeg = guessAngle;
        endDeg = 180;
    }
    if (endDeg - startDeg < 1) return;

    // Fill highlight
    if (isSelected) {
        ctx.fillStyle = 'rgba(255, 190, 30, 0.4)';
    } else if (isHover) {
        ctx.fillStyle = 'rgba(180, 200, 255, 0.3)';
    }
    if (isSelected || isHover) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, gameAngleToCanvas(startDeg), gameAngleToCanvas(endDeg), false);
        ctx.closePath();
        ctx.fill();

        // Border on the highlighted area
        ctx.strokeStyle = isSelected ? 'rgba(255, 190, 30, 0.7)' : 'rgba(180, 200, 255, 0.5)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, cy, r - 1, gameAngleToCanvas(startDeg), gameAngleToCanvas(endDeg), false);
        ctx.stroke();
    }
}

function drawCounterLabels(ctx, cx, cy, r, guessAngle, selectedSide, hoverSide) {
    ['LEFT', 'RIGHT'].forEach(side => {
        const startDeg = side === 'LEFT' ? 0 : guessAngle;
        const endDeg = side === 'LEFT' ? guessAngle : 180;
        if (endDeg - startDeg < 3) return;

        const midDeg = (startDeg + endDeg) / 2;
        const labelRad = gameAngleToCanvas(Math.max(8, Math.min(172, midDeg)));
        const labelR = r * 0.5;
        const lx = cx + Math.cos(labelRad) * labelR;
        const ly = cy + Math.sin(labelRad) * labelR;

        const isActive = side === selectedSide;
        const isHover = !selectedSide && side === hoverSide;
        const fontSize = Math.round(r * 0.1);

        // Text with outline for readability
        ctx.font = `bold ${fontSize}px 'Segoe UI'`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Outline
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.strokeText(side, lx, ly);

        // Fill
        if (isActive) {
            ctx.fillStyle = '#fff';
        } else if (isHover) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        }
        ctx.fillText(side, lx, ly);
    });
}

// The shutter: a dark half-disc over the face that swings open clockwise (left end first) on reveal.
// progress 0 = closed, 1 = fully open. It pauses a moment just before it starts, for suspense.
function drawRevealCover(ctx, cx, cy, r, progress) {
    if (progress >= 1) return;
    const p = Math.max(0, (progress - 0.12) / 0.88);
    const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
    const openTo = eased * 180; // degrees uncovered from the left end
    if (openTo >= 180) return;
    ctx.save();
    const g = ctx.createLinearGradient(0, cy - r, 0, cy);
    g.addColorStop(0, '#2b3358');
    g.addColorStop(1, '#151a33');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, r + 1, gameAngleToCanvas(openTo), gameAngleToCanvas(180), false);
    ctx.closePath();
    ctx.fill();
    // leading edge of the shutter
    const e = gameAngleToCanvas(openTo);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(e) * (r + 1), cy + Math.sin(e) * (r + 1));
    ctx.stroke();
    ctx.restore();
}

function drawScorePopups(ctx) {
    const now = performance.now();
    scorePopups = scorePopups.filter(pop => {
        const elapsed = now - pop.startTime;
        if (elapsed < 0) return true;
        if (elapsed > pop.duration) return false;
        const progress = elapsed / pop.duration;
        ctx.save();
        ctx.globalAlpha = 1 - progress;
        ctx.font = `bold ${Math.round(22 * (1 + progress * 0.3))}px 'Segoe UI'`;
        ctx.fillStyle = pop.color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // Position from the current dial geometry, which can change if the canvas resizes mid-popup
        const x = dialGeo.cx + Math.cos(pop.angle) * dialGeo.radius * 0.6;
        const y = dialGeo.cy + Math.sin(pop.angle) * dialGeo.radius * 0.6;
        ctx.fillText(pop.text, x, y - progress * 50);
        ctx.restore();
        return true;
    });
}

function renderDial() {
    const canvas = document.getElementById('dialCanvas');
    const ctx = canvas.getContext('2d');
    const { cx, cy, radius } = dialGeo;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (radius <= 0) return;

    drawDialBackground(ctx, cx, cy, radius);

    // Target zone: visible to the hinter during CLUE_ENTRY, and to everyone at REVEAL (under the shutter)
    // ("See the board" after the game: the last reveal, target and pointer, stays drawn)
    const endBoard = gameState.phase === GamePhase.GAME_OVER && !!gameState.endView;
    const showTarget = endBoard || ([GamePhase.CLUE_ENTRY, GamePhase.REVEAL].includes(gameState.phase) && gameState.round.revealed !== false);
    if (showTarget) drawTargetZone(ctx, cx, cy, radius, gameState.round.targetAngle, 1);

    if (revealAnim.active && gameState.phase === GamePhase.REVEAL) {
        const progress = Math.min(1, (performance.now() - revealAnim.startTime) / revealAnim.duration);
        drawRevealCover(ctx, cx, cy, radius, progress);
        if (progress >= 1) revealAnim.active = false;
    }

    // Counter guess highlights (before pointer so pointer draws on top)
    if (gameState.phase === GamePhase.COUNTER_GUESS) {
        const gA = gameState.round.guessAngle;
        // Draw highlights
        if (counterSelectedSide) {
            drawCounterHighlight(ctx, cx, cy, radius, gA, counterSelectedSide, true, false);
        } else if (counterHoverSide) {
            drawCounterHighlight(ctx, cx, cy, radius, gA, counterHoverSide, false, true);
        }
        // Always draw both labels on top
        drawCounterLabels(ctx, cx, cy, radius, gA, counterSelectedSide, counterHoverSide);
    }

    // Pointer
    // NET_WAIT: an online phone waiting on someone else; it shows the pointer once the guess is locked
    const showPointer = endBoard || [GamePhase.GUESS_PHASE, GamePhase.COUNTER_GUESS, GamePhase.REVEAL].includes(gameState.phase) ||
        (gameState.phase === 'NET_WAIT' && !!gameState.round.guessLocked);
    if (showPointer) {
        drawPointer(ctx, cx, cy, radius, gameState.round.guessAngle);
    }
    drawKnob(ctx, cx, cy, radius);

    drawScorePopups(ctx);

    if (revealAnim.active || scorePopups.length > 0) {
        requestAnimationFrame(renderDial);
    }
}

// ================================================================
// CANVAS SIZING
// ================================================================
function resizeCanvas() {
    const canvas = document.getElementById('dialCanvas');
    const container = document.getElementById('dialContainer');
    if (!container) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.getContext('2d').scale(dpr, dpr);

    // Flat edge of the half-circle sits at cy, the arc rises to cy - radius, and the spectrum card
    // sits just under the flat edge. The dial + card group is centred in the space left over.
    const padTop = 12, padBottom = 8;
    const spec = document.getElementById('specCard');
    let specH = h < 300 ? 40 : 52;
    let sw = 0;
    // Two passes: long card wording (e.g. "Superpower Side Effect: Terrible") wraps to more lines on a
    // narrow card, so the card grows to fit its words and the dial gives up that height.
    for (let pass = 0; pass < 3; pass++) {
        // gap = 12px + the knob's radius (r * 0.08), so the knob never touches the card;
        // the rim (r * 0.045, at least 6px) sits above the face and must fit too
        const maxRadiusByHeight = Math.min((h - padTop - padBottom - specH - 12) / 1.125, (h - padTop - padBottom - specH - 18) / 1.08);
        const maxRadiusByWidth = (w - 20) / 2;
        dialGeo.radius = Math.max(0, Math.min(maxRadiusByHeight, maxRadiusByWidth));
        if (!spec) break;
        sw = Math.min(w - 16, Math.max(2 * dialGeo.radius + 16, Math.min(320, w - 16)));
        spec.style.width = sw + 'px';
        let words = 0;
        spec.querySelectorAll('.spec-half > span:not(.spec-arrow)').forEach(s => { words = Math.max(words, s.getBoundingClientRect().height); });
        const need = Math.ceil(words) + 10;
        if (need <= specH) break;
        specH = need;
    }
    const specGap = 12 + dialGeo.radius * 0.08;
    const rim = Math.max(6, dialGeo.radius * 0.045);
    const groupH = rim + dialGeo.radius + specGap + specH;
    const top = Math.max(padTop, (h - groupH) / 2);
    dialGeo.cy = top + rim + dialGeo.radius;
    dialGeo.cx = w / 2;
    if (spec) {
        spec.style.setProperty('--spec-h', specH + 'px');
        spec.style.width = sw + 'px';
        spec.style.left = ((w - sw) / 2) + 'px';
        spec.style.top = (dialGeo.cy + specGap) + 'px';
    }
    renderDial();
}

// ================================================================
// EVENT HANDLING
// ================================================================
function getCanvasPos(e) {
    const canvas = document.getElementById('dialCanvas');
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - rect.left, y: clientY - rect.top };
}

function isInDial(px, py) {
    const { cx, cy, radius } = dialGeo;
    const dist = Math.sqrt((px - cx) ** 2 + (py - cy) ** 2);
    return dist <= radius + 15 && py <= cy + 15;
}

function getSideOfPointer(px, py) {
    const angle = getAngleFromMouse(px, py);
    return angle < gameState.round.guessAngle ? 'LEFT' : 'RIGHT';
}

function handlePointerDown(e) {
    const pos = getCanvasPos(e);

    if (gameState.phase === GamePhase.GUESS_PHASE) {
        e.preventDefault();
        if (isInDial(pos.x, pos.y) && canMoveDial()) {
            isDragging = true;
            setGuess(getAngleFromMouse(pos.x, pos.y));
        }
    } else if (gameState.phase === GamePhase.COUNTER_GUESS) {
        e.preventDefault();
        if (isInDial(pos.x, pos.y)) {
            pickCounterSide(getSideOfPointer(pos.x, pos.y));
        }
    }
}

// The left/right call: a tap on the dial, or on the coloured half of the card under it.
function pickCounterSide(side) {
    if (gameState.phase !== GamePhase.COUNTER_GUESS) return;
    counterSelectedSide = side;
    counterHoverSide = null;
    document.getElementById('counterSubmitBtn').style.visibility = 'visible';
    renderDial();
}

function handlePointerMove(e) {
    const pos = getCanvasPos(e);
    const canvas = document.getElementById('dialCanvas');

    if (gameState.phase === GamePhase.GUESS_PHASE) {
        if (isDragging) {
            e.preventDefault();
            setGuess(getAngleFromMouse(pos.x, pos.y));
        }
        canvas.style.cursor = isInDial(pos.x, pos.y) ? 'grab' : 'default';
    } else if (gameState.phase === GamePhase.COUNTER_GUESS) {
        if (isInDial(pos.x, pos.y)) {
            const newSide = getSideOfPointer(pos.x, pos.y);
            if (!counterSelectedSide && newSide !== counterHoverSide) {
                counterHoverSide = newSide;
                renderDial();
            }
            canvas.style.cursor = 'pointer';
        } else {
            if (counterHoverSide !== null) {
                counterHoverSide = null;
                renderDial();
            }
            canvas.style.cursor = 'default';
        }
    } else {
        canvas.style.cursor = 'default';
    }
}

function handlePointerUp() {
    const was = isDragging;
    isDragging = false;
    if (was && typeof onGuessMoved === 'function') onGuessMoved(gameState.round.guessAngle, true);
}

// Every pointer move goes through here: clamps, ticks once per dial section crossed, redraws.
function setGuess(angle) {
    const a = Math.max(0, Math.min(180, angle));
    const before = Math.floor(gameState.round.guessAngle / SECTION_DEG);
    gameState.round.guessAngle = a;
    if (Math.floor(a / SECTION_DEG) !== before && window.FX) FX.play('dialTick');
    renderDial();
    if (typeof onGuessMoved === 'function') onGuessMoved(a);
}

// Fine adjust: the arrow buttons move the pointer 1 degree per tap, and keep going while held.
let nudgeTimer = null;
function startNudge(dir) {
    if (gameState.phase !== GamePhase.GUESS_PHASE || !canMoveDial()) return;
    stopNudge();
    setGuess(gameState.round.guessAngle + dir);
    let delay = 380;
    const step = () => { setGuess(gameState.round.guessAngle + dir); delay = Math.max(40, delay * 0.8); nudgeTimer = setTimeout(step, delay); };
    nudgeTimer = setTimeout(step, delay);
}
function stopNudge() {
    if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = null; if (typeof onGuessMoved === 'function') onGuessMoved(gameState.round.guessAngle, true); }
}
// Lock In Guess (or the guess timer running out). Co-op has no left/right call: straight to the reveal.
function lockGuess() {
    if (gameState.phase !== GamePhase.GUESS_PHASE) return;
    if (gameState.mode === 'online' && window.WLNet) { WLNet.guess(gameState.round.guessAngle); return; }
    setPhase(isCoop() ? GamePhase.REVEAL : GamePhase.COUNTER_GUESS);
}

// Guess timer (Settings, off by default, one phone only): counts down in the corner of the dial and
// locks the guess where it is at 0. The badge floats over the dial, so nothing moves when it shows.
let guessTimer = null;
function stopGuessTimer() {
    if (guessTimer) { clearInterval(guessTimer); guessTimer = null; }
    const b = document.getElementById('guessTimer');
    if (b) b.classList.remove('on', 'low');
}
function startGuessTimer() {
    stopGuessTimer();
    if (!opts.timer || gameState.mode === 'online') return;
    const b = document.getElementById('guessTimer');
    const end = Date.now() + opts.timer * 1000;
    const myRound = gameState.roundNumber;
    const tick = () => {
        if (gameState.phase !== GamePhase.GUESS_PHASE || gameState.roundNumber !== myRound) { stopGuessTimer(); return; }
        const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
        b.textContent = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `0:${String(left).padStart(2, '0')}`;
        b.classList.toggle('low', left <= 10);
        if (left === 0) {
            stopGuessTimer();
            stopNudge();
            isDragging = false;
            if (window.FX) FX.play('miss');
            lockGuess();
        }
    };
    b.classList.add('on');
    tick();
    guessTimer = setInterval(tick, 250);
}

// Overridden by online play (only the guessing team may move the dial there)
function canMoveDial() { return gameState.mode !== 'online' || !!(window.WLNet && WLNet.canMove()); }

function setupEventListeners() {
    const canvas = document.getElementById('dialCanvas');
    canvas.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('mousemove', handlePointerMove);
    window.addEventListener('mouseup', handlePointerUp);
    canvas.addEventListener('touchstart', handlePointerDown, { passive: false });
    document.querySelector('.spec-half.left').addEventListener('click', () => pickCounterSide('LEFT'));
    document.querySelector('.spec-half.right').addEventListener('click', () => pickCounterSide('RIGHT'));
    window.addEventListener('touchmove', (e) => {
        if (isDragging && gameState.phase === GamePhase.GUESS_PHASE) {
            e.preventDefault();
            const pos = getCanvasPos(e);
            setGuess(getAngleFromMouse(pos.x, pos.y));
        }
    }, { passive: false });
    window.addEventListener('touchend', handlePointerUp);
    window.addEventListener('resize', resizeCanvas);
    // Panels above the dial (clue entry, guess, reveal) change the container's height without a window resize
    if (window.ResizeObserver) new ResizeObserver(() => resizeCanvas()).observe(document.getElementById('dialContainer'));

    document.getElementById('psychicReadyBtn').addEventListener('click', () => setPhase(GamePhase.CLUE_ENTRY));
    document.getElementById('submitClueBtn').addEventListener('click', submitClue);
    // online play (js/wl-net.mjs): each decision goes to the room instead of moving the game on here
    const net = () => gameState.mode === 'online' && window.WLNet;
    document.getElementById('lockGuessBtn').addEventListener('click', lockGuess);
    document.getElementById('counterSubmitBtn').addEventListener('click', () => {
        if (counterSelectedSide) {
            if (net()) { WLNet.counter(counterSelectedSide); return; }
            gameState.round.counterGuess = counterSelectedSide;
            setPhase(GamePhase.REVEAL);
        }
    });
    document.getElementById('nextRoundBtn').addEventListener('click', () => net() ? WLNet.next() : nextRound());
    [['nudgeLeft', -1], ['nudgeRight', 1]].forEach(([id, dir]) => {
        const b = document.getElementById(id);
        b.addEventListener('pointerdown', (e) => { e.preventDefault(); startNudge(dir); });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, stopNudge));
        b.addEventListener('contextmenu', (e) => e.preventDefault());
        // keyboard / switch access: Enter or Space on the button
        b.addEventListener('click', (e) => { if (e.detail === 0 && canMoveDial()) setGuess(gameState.round.guessAngle + dir); });
    });
    document.addEventListener('keydown', (e) => {
        if (gameState.phase !== GamePhase.GUESS_PHASE || !canMoveDial()) return;
        if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            setGuess(gameState.round.guessAngle + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 5 : 1));
        }
    });
    document.getElementById('clueInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitClue();
    });
}

// ================================================================
// CARD & SCORING LOGIC
// ================================================================
// Cards seen on this device in earlier games come last, so the next game doesn't repeat them
const SEEN_KEY = 'wavelength:seen';
const cardKey = (c) => c.left + '|' + c.right;
function loadSeen() { try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch (e) { return new Set(); } }
function drawCard() {
    let available = SPECTRUM_CARDS.map((_, i) => i).filter(i => !gameState.usedCardIndices.includes(i));
    if (available.length === 0) { gameState.usedCardIndices = []; return drawCard(); }
    const seen = loadSeen();
    let fresh = available.filter(i => !seen.has(cardKey(SPECTRUM_CARDS[i])));
    if (fresh.length === 0) { // every card in these lists has been seen: start the cycle again
        SPECTRUM_CARDS.forEach(c => seen.delete(cardKey(c)));
        fresh = available;
    }
    const idx = fresh[Math.floor(Math.random() * fresh.length)];
    gameState.usedCardIndices.push(idx);
    seen.add(cardKey(SPECTRUM_CARDS[idx]));
    try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-2000))); } catch (e) { /* not saved: cards may repeat */ }
    return SPECTRUM_CARDS[idx];
}

function generateTargetAngle() {
    // Snap to section centers (multiples of 9°, offset by 4.5°)
    // so the target zones align cleanly with the grid.
    // Need ±22.5° to fit, so center must be in [22.5, 157.5].
    // Section centers: 4.5, 13.5, 22.5, ..., 175.5
    // Valid: 22.5 to 157.5 → indices 2 to 17 (of 0-19)
    const idx = Math.floor(Math.random() * 16) + 2; // 2..17
    return idx * 9 + 4.5;
}

function calculateScore(targetAngle, guessAngle) {
    const diff = Math.abs(targetAngle - guessAngle);
    if (diff <= ZONE_BULLSEYE) return 4;
    if (diff <= ZONE_CLOSE) return 3;
    if (diff <= ZONE_NEAR) return 2;
    return 0;
}

function getScoreLabel(points) {
    if (points === 4) return { text: 'Bullseye! (4 pts)', cls: 'bullseye' };
    if (points === 3) return { text: 'Close! (3 pts)', cls: 'close' };
    if (points === 2) return { text: 'Near (2 pts)', cls: 'near' };
    return { text: 'Miss (0 pts)', cls: 'miss' };
}

function resolveRound() {
    const { targetAngle, guessAngle, counterGuess } = gameState.round;
    const activeTeamPoints = calculateScore(targetAngle, guessAngle);
    if (isCoop()) {
        const c = WL_COOP.points(activeTeamPoints);
        gameState.round.pointsAwarded = { activeTeam: c.points, opposingTeam: 0, bull: c.extraCard };
        if (c.extraCard) gameState.cardsLeft++;
        gameState.teams[0].score += c.points;
        gameState.roundHistory.push({ ...gameState.round, team: 0 });
        return gameState.round.pointsAwarded;
    }
    const opposingTeamIndex = 1 - gameState.activeTeamIndex;
    let counterCorrect = false;
    if (counterGuess && activeTeamPoints < 4) {
        const targetIsRight = targetAngle > guessAngle;
        counterCorrect = (counterGuess === 'RIGHT' && targetIsRight) || (counterGuess === 'LEFT' && !targetIsRight);
    }
    gameState.round.pointsAwarded = { activeTeam: activeTeamPoints, opposingTeam: counterCorrect ? 1 : 0 };
    gameState.teams[gameState.activeTeamIndex].score += activeTeamPoints;
    gameState.teams[opposingTeamIndex].score += (counterCorrect ? 1 : 0);
    gameState.roundHistory.push({ ...gameState.round, team: gameState.activeTeamIndex });
    return gameState.round.pointsAwarded;
}

function getCurrentHinter() {
    const team = gameState.teams[gameState.activeTeamIndex];
    return team.players[team.hinterIndex];
}

function advanceHinter(teamIndex) {
    const team = gameState.teams[teamIndex];
    team.hinterIndex = (team.hinterIndex + 1) % team.players.length;
}

// ================================================================
// PHASE MANAGEMENT
// ================================================================
function showScreen(screenId) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(screenId).classList.add('active');
}

function showPanel(panelId) {
    document.querySelectorAll('.phase-panel').forEach(p => p.style.display = 'none');
    if (panelId) document.getElementById(panelId).style.display = 'flex';
}

function showClueBar(show) {
    document.getElementById('clueBar').style.display = show ? 'block' : 'none';
}

function hidePrepOverlay() {
    document.getElementById('psychicPrepOverlay').classList.remove('active');
}

function updateScoreboard() {
    const t1 = gameState.teams[0];
    const t2 = gameState.teams[1];
    const coop = isCoop();
    document.getElementById('team1ScoreDisplay').textContent = `${t1.name}: ${t1.score}`;
    // co-op: the right-hand pill counts the cards still in the deck (after this one)
    document.getElementById('team2ScoreDisplay').textContent = coop ? `Cards left: ${gameState.cardsLeft}` : `${t2.name}: ${t2.score}`;
    const hinter = getCurrentHinter();
    const team = gameState.teams[gameState.activeTeamIndex];
    document.getElementById('roundInfo').innerHTML =
        `<div>${coop ? `Card ${gameState.roundNumber}${isChal() ? ' ' + Profile.markHTML() : ' · co-op'}` : `Round ${gameState.roundNumber} · to ${gameState.targetScore}`}</div><div class="hinter-info" style="color:${team.color}">${escapeHtml(hinter)} is hinting</div>`;
}

function updateSpectrumLabels() {
    const card = gameState.round.spectrumCard;
    if (!card) return;
    const changed = document.getElementById('spectrumLeft').textContent !== card.left || document.getElementById('spectrumRight').textContent !== card.right;
    document.getElementById('spectrumLeft').textContent = card.left;
    document.getElementById('spectrumRight').textContent = card.right;
    document.getElementById('specCard').classList.add('on');
    if (changed) resizeCanvas(); // the card's height follows its wording
}

// ================================================================
// SHEETS
// ================================================================
const sheetDone = {};   // the phone's Back closes an open sheet (profile kit)
function openSheet(id) {
    document.getElementById(id).classList.add('open');
    if (window.Profile && !sheetDone[id]) sheetDone[id] = Profile.backStep(() => closeSheet(id));
}
function closeSheet(id) {
    document.getElementById(id).classList.remove('open');
    const done = sheetDone[id]; sheetDone[id] = null; if (done) done();
    if (id === 'onlineSheet' && window.WLNet) WLNet.closed();
}
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('.app-dialog-backdrop')) return;
    const open = [...document.querySelectorAll('.sheet-backdrop.open')].pop();
    if (open) closeSheet(open.id);
});

function updateCardsButton() {
    let n = 0;
    selectedListIndices.forEach(i => { n += CARD_LISTS[i].cards.length; });
    const lists = selectedListIndices.size;
    document.getElementById('cardsBtnCount').textContent = lists === 1 ? `${n}` : `${lists} lists · ${n}`;
}

// Reveal: the shutter swings open (with a whoosh), then the score sounds and a "+N" floats up.
// With Animations off the shutter is already open and only the sounds play.
function playReveal(points) {
    gameState.round.revealed = true;
    const anim = !window.FX || FX.settings.animations;
    const fast = window.FX && FX.settings.animSpeed === 'fast';
    revealAnim.duration = anim ? (fast ? 700 : 1300) : 0;
    revealAnim.active = anim;
    revealAnim.startTime = performance.now();
    requestAnimationFrame(renderDial);
    if (window.FX) FX.play('shutter');
    const pts = points.activeTeam;
    setTimeout(() => {
        if (gameState.phase !== GamePhase.REVEAL) return;
        if (window.FX) {
            if (pts === 4 || points.bull) FX.celebrate({ kind: 'big', at: document.getElementById('dialCanvas'), colors: ['#5b9bff', '#ffd700', '#ffffff'] });
            else FX.play(pts === 3 ? 'ding' : pts === 2 ? 'pop' : 'miss');
            if (points.opposingTeam) setTimeout(() => FX.play('chip'), 260);
        }
        if (pts > 0) scorePopups.push({ text: `+${pts}`, angle: gameAngleToCanvas(gameState.round.targetAngle), color: '#ffd700', startTime: performance.now(), duration: 1500 });
        requestAnimationFrame(renderDial);
    }, revealAnim.duration);
}

const PHASE_SOUND = { PSYCHIC_PREP: 'turn', GUESS_PHASE: 'cardFlip', COUNTER_GUESS: 'place' };

function setPhase(newPhase) {
    if (window.FX && PHASE_SOUND[newPhase] && gameState.phase !== newPhase) FX.play(PHASE_SOUND[newPhase]);
    gameState.phase = newPhase;
    saveGame();
    stopGuessTimer();

    switch (newPhase) {
        case GamePhase.MENU:
            showScreen('menuScreen');
            return;

        case GamePhase.PSYCHIC_PREP: {
            showScreen('gameScreen');
            updateScoreboard();
            updateSpectrumLabels();
            showClueBar(false);
            showPanel(null);
            const team = gameState.teams[gameState.activeTeamIndex];
            const hinter = getCurrentHinter();
            document.getElementById('psychicPrepTitle').textContent = `${team.name}'s Turn`;
            document.getElementById('psychicPrepTitle').style.color = team.color;
            document.getElementById('psychicPrepHinter').innerHTML = `<span style="color:${team.color}">${escapeHtml(hinter)}</span> is the Hinter`;
            document.getElementById('psychicPrepDesc').innerHTML = `<strong>${escapeHtml(hinter)}</strong> will see the target.<br>Everyone else, <strong>look away!</strong>${isChal() ? '<br><br>' + Profile.markHTML() : ''}`;
            document.getElementById('psychicPrepOverlay').classList.add('active');
            renderDial();
            break;
        }

        case GamePhase.CLUE_ENTRY: {
            hidePrepOverlay();
            gameState.round.revealed = true;
            const card = gameState.round.spectrumCard;
            const hinter = getCurrentHinter();
            document.getElementById('clueEntryTitle').textContent = `${hinter}, Enter Your Clue`;
            document.getElementById('spectrumReminder').innerHTML = `${escapeHtml(card.left)} <span class="arrow">&larr;&rarr;</span> ${escapeHtml(card.right)}`;
            document.getElementById('clueInput').value = '';
            showClueBar(false);
            showPanel('clueEntryPanel');
            setTimeout(() => document.getElementById('clueInput').focus(), 100);
            renderDial();
            break;
        }

        case GamePhase.GUESS_PHASE: {
            gameState.round.revealed = false; // hide target for guessers
            gameState.round.guessAngle = 90;
            const team = gameState.teams[gameState.activeTeamIndex];
            const hinter = getCurrentHinter();
            // Filter by position, not name, so a teammate who shares the hinter's name is still listed
            const teammates = team.players.filter((p, i) => i !== team.hinterIndex);
            document.getElementById('guessInstruction').innerHTML =
                `<strong style="color:${team.color}">${escapeHtml(teammates.join(', '))}</strong> — drag the pointer to guess`;
            document.getElementById('clueBarText').textContent = gameState.round.clue;
            showClueBar(true);
            showPanel('guessPanel');
            renderDial();
            startGuessTimer();
            break;
        }

        case GamePhase.COUNTER_GUESS: {
            const opposingTeam = gameState.teams[1 - gameState.activeTeamIndex];
            document.getElementById('counterTitle').innerHTML =
                `<span style="color:${opposingTeam.color}">${escapeHtml(opposingTeam.name)}</span> — tap the side you think the target center is on`;
            counterHoverSide = null;
            counterSelectedSide = null;
            document.getElementById('counterSubmitBtn').style.visibility = 'hidden'; // keeps its space: the dial must not jump when a side is picked
            showClueBar(true);
            showPanel('counterPanel');
            renderDial();
            break;
        }

        case GamePhase.REVEAL: {
            const points = gameState.round.pointsAwarded || resolveRound();
            playReveal(points);

            const activeTeam = gameState.teams[gameState.activeTeamIndex];
            const opposingTeam = gameState.teams[1 - gameState.activeTeamIndex];
            const coop = isCoop();
            const label = coop && points.bull ? { text: 'Bullseye! (3 pts + 1 card)', cls: 'bullseye' } : getScoreLabel(points.activeTeam);

            let html = `<div class="score-label ${label.cls}">${label.text}</div>`;
            html += `<div class="score-divider"></div>`;
            html += `<div class="score-row"><span style="color:${activeTeam.color}">${escapeHtml(activeTeam.name)}</span><span class="points ${points.activeTeam > 0 ? 'gold' : 'red'}">+${points.activeTeam}</span></div>`;
            if (coop) html += `<div class="score-row"><span>Cards left</span><span class="points">${gameState.cardsLeft}</span></div>`;
            else html += `<div class="score-row"><span style="color:${opposingTeam.color}">${escapeHtml(opposingTeam.name)}</span><span class="points ${points.opposingTeam > 0 ? 'green' : 'red'}">+${points.opposingTeam}</span></div>`;
            const call = gameState.round.counterGuess;
            if (call && !coop) {
                const side = call === 'LEFT' ? 'left' : 'right';
                const why = points.activeTeam === 4 ? `called ${side} (no point on a bullseye)` : `called ${side}: ${points.opposingTeam ? 'correct' : 'wrong'}`;
                html += `<div class="score-why">${escapeHtml(opposingTeam.name)} ${why}</div>`;
            }
            document.getElementById('revealScoreCard').innerHTML = html;

            showClueBar(true);
            // The score card's space is kept from the start (so the dial doesn't jump), but the card and the
            // new scores only show once the shutter is open.
            showPanel('revealPanel');
            document.getElementById('nextRoundBtn').style.display = '';
            document.getElementById('endBar').classList.remove('on');
            const panel = document.getElementById('revealPanel');
            panel.classList.toggle('waiting', revealAnim.duration > 0);
            const myRound = gameState.roundNumber;
            setTimeout(() => {
                if (gameState.phase !== GamePhase.REVEAL || gameState.roundNumber !== myRound) return;
                panel.classList.remove('waiting');
                updateScoreboard();
            }, revealAnim.duration);
            break;
        }

        case GamePhase.GAME_OVER: {
            gameState.endView = false;
            showScreen('gameOverScreen');
            if (isCoop()) {
                // co-op: the total is read off the rating table
                const team = gameState.teams[0];
                const r = WL_COOP.rating(team.score);
                document.getElementById('winnerTitle').textContent = r.text;
                document.getElementById('winnerTitle').style.color = team.color;
                document.getElementById('finalScores').innerHTML = `<div class="final-score-card${r.won ? ' winner' : ''}"><div class="team-name" style="color:${team.color}">${escapeHtml(team.name)}</div><div class="score-value" style="color:${team.color}">${team.score}</div><div class="coop-note">${gameState.roundNumber} cards · 16+ wins</div></div>`;
                if (window.FX) { if (r.won) FX.celebrate({ kind: 'win', colors: [team.color, '#ffd700', '#ffffff'] }); else FX.play('miss'); }
                if (typeof onGameOver === 'function') onGameOver(team);
                break;
            }
            // Both teams can pass the target in one round (guess points + counter point): the higher score wins
            const [t1, t2] = gameState.teams;
            const winner = t2.score > t1.score ? t2 : t1;
            document.getElementById('winnerTitle').textContent = `${winner.name} Wins!`;
            document.getElementById('winnerTitle').style.color = winner.color;
            let html = '';
            gameState.teams.forEach(team => {
                const isWinner = team === winner;
                html += `<div class="final-score-card ${isWinner ? 'winner' : ''}"><div class="team-name" style="color:${team.color}">${escapeHtml(team.name)}</div><div class="score-value" style="color:${team.color}">${team.score}</div></div>`;
            });
            document.getElementById('finalScores').innerHTML = html;
            if (window.FX) FX.celebrate({ kind: 'win', colors: [winner.color, '#ffd700', '#ffffff'] });
            if (typeof onGameOver === 'function') onGameOver(winner);
            break;
        }
    }
}

// ================================================================
// GAME ACTIONS
// ================================================================
function startGame() {
    const name1 = document.getElementById('team1NameInput').value.trim() || 'Team 1';
    const name2 = document.getElementById('team2NameInput').value.trim() || 'Team 2';
    const players1 = getPlayersFromList('team1Players');
    const players2 = getPlayersFromList('team2Players');
    const coop = opts.coop;
    if (players1.length < 2) { document.getElementById('menuError').textContent = `${name1} needs at least 2 players`; return; }
    if (!coop && players2.length < 2) { document.getElementById('menuError').textContent = `${name2} needs at least 2 players`; return; }

    // Build card pool from selected lists
    SPECTRUM_CARDS = [];
    selectedListIndices.forEach(i => SPECTRUM_CARDS.push(...CARD_LISTS[i].cards));
    if (SPECTRUM_CARDS.length < 3) {
        document.getElementById('menuError').textContent = 'Select card lists with at least 3 cards total';
        return;
    }
    document.getElementById('menuError').textContent = '';

    gameState.teams[0] = { name: name1, score: 0, color: '#00d9ff', players: players1, hinterIndex: Math.floor(Math.random() * players1.length) };
    gameState.teams[1] = { name: name2, score: 0, color: '#ff6b6b', players: players2, hinterIndex: Math.floor(Math.random() * players2.length) };
    gameState.mode = 'friends';
    gameState.id = Date.now(); // the game log's key
    gameState.coop = coop;
    if (coop) {
        // co-op: one team plays the whole deck (7 cards; this first one is dealt now)
        gameState.activeTeamIndex = 0;
        gameState.cardsLeft = WL_COOP.CARDS - 1;
    } else {
        gameState.activeTeamIndex = Math.random() < 0.5 ? 0 : 1;
        // Second team gets 1 bonus point for going second
        gameState.teams[1 - gameState.activeTeamIndex].score = 1;
        gameState.cardsLeft = 0;
    }
    gameState.roundNumber = 1;
    gameState.usedCardIndices = [];
    gameState.roundHistory = [];
    saveSetup();
    gameState.recorded = false;
    gameState.myTeam = -1; // one phone: nobody's team is "mine"
    gameState.targetScore = parseInt(document.getElementById('targetScoreSelect').value);

    gameState.round = { spectrumCard: drawCard(), targetAngle: generateTargetAngle(), hinterName: getCurrentHinter(), clue: '', guessAngle: 90, counterGuess: null, pointsAwarded: null, revealed: false };
    setPhase(GamePhase.PSYCHIC_PREP);
    resizeCanvas();
}

function submitClue() {
    const clue = document.getElementById('clueInput').value.trim();
    if (!clue) return;
    if (gameState.mode === 'online' && window.WLNet) { WLNet.clue(clue); return; }
    gameState.round.clue = clue;
    setPhase(GamePhase.GUESS_PHASE);
}

function nextRound() {
    if (isCoop()) {
        if (gameState.cardsLeft <= 0) { setPhase(GamePhase.GAME_OVER); return; }
        gameState.cardsLeft--;
        advanceHinter(0);
    } else {
        if (gameState.teams.find(t => t.score >= gameState.targetScore)) { setPhase(GamePhase.GAME_OVER); return; }
        advanceHinter(gameState.activeTeamIndex);
        gameState.activeTeamIndex = 1 - gameState.activeTeamIndex;
    }
    gameState.roundNumber++;
    gameState.round = { spectrumCard: drawCard(), targetAngle: generateTargetAngle(), hinterName: getCurrentHinter(), clue: '', guessAngle: 90, counterGuess: null, pointsAwarded: null, revealed: false };
    revealAnim.active = false;
    scorePopups = [];
    setPhase(GamePhase.PSYCHIC_PREP);
}

// Tim, 2026-12-09: "Once a game finishes, the user wants to be able to see how everything went ... or just
// have a picture of the board". "See the board" shows the final dial (last card, target, pointer, scores and
// the last score card); the Game over bar's "Show result" goes back to the game-over screen.
function seeBoard() {
    if (gameState.phase !== GamePhase.GAME_OVER || !gameState.round || !gameState.round.spectrumCard) return;
    gameState.endView = true;
    revealAnim.active = false;
    scorePopups = [];
    showScreen('gameScreen');
    hidePrepOverlay();
    updateScoreboard();
    updateSpectrumLabels();
    document.getElementById('clueBarText').textContent = gameState.round.clue || '';
    showClueBar(!!gameState.round.clue);
    showPanel('revealPanel');
    document.getElementById('revealPanel').classList.remove('waiting');
    document.getElementById('nextRoundBtn').style.display = 'none';
    const title = document.getElementById('winnerTitle');
    document.getElementById('endBarText').innerHTML = `Game over · <span style="color:${title.style.color}">${escapeHtml(title.textContent.replace(/!$/, '').replace(/ Wins$/, ' wins'))}</span>`;
    document.getElementById('endBar').classList.add('on');
    resizeCanvas();
    renderDial();
}
function showResult() {
    gameState.endView = false;
    showScreen('gameOverScreen');
}

function goToMenu() {
    if (gameState.mode === 'online' && window.WLNet) { WLNet.leave(); return; }
    gameState.phase = GamePhase.MENU;
    saveGame();
    showScreen('menuScreen');
}

// ================================================================
// SAVED GAME: a reload (or iPhone dropping the tab) comes back to the game in progress
// ================================================================
const GAME_KEY = 'wavelength:game';
function saveGame() {
    logSync();
    try {
        const live = gameState.phase !== GamePhase.MENU && gameState.phase !== GamePhase.GAME_OVER && gameState.mode !== 'online';
        if (!live) { localStorage.removeItem(GAME_KEY); return; }
        localStorage.setItem(GAME_KEY, JSON.stringify({ v: 1, state: gameState, pool: SPECTRUM_CARDS }));
    } catch (e) { /* storage blocked or full: the game just isn't saved */ }
}
function resumeGame() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(GAME_KEY) || 'null'); } catch (e) { saved = null; }
    const st = saved && saved.v === 1 && saved.state;
    if (!st || !Array.isArray(st.teams) || st.teams.length !== 2 || !st.round || !st.round.spectrumCard || !Array.isArray(saved.pool) || !saved.pool.length) return false;
    if (!GamePhase[st.phase] || st.phase === GamePhase.MENU || st.phase === GamePhase.GAME_OVER) return false;
    Object.assign(gameState, st);
    SPECTRUM_CARDS = saved.pool;
    showScreen('gameScreen');
    updateScoreboard();
    updateSpectrumLabels();
    document.getElementById('clueBarText').textContent = gameState.round.clue || '';
    resizeCanvas();
    // the hinter's screen is never shown straight after a reload: everyone looks away again first
    const phase = st.phase === GamePhase.CLUE_ENTRY ? GamePhase.PSYCHIC_PREP : st.phase;
    gameState.phase = GamePhase.MENU; // so the phase sound plays like a fresh turn
    setPhase(phase);
    return true;
}

// ================================================================
// INITIALIZATION
// ================================================================
const BUILD = 24;

// ================================================================
// MY STATS (game-profile kit; Wavelength's achievements are in js/profile-wl.js)
// ================================================================
function setupProfile() {
    if (!window.Profile || !window.WL_PROFILE) return;
    Profile.init({
        game: 'wavelength',
        achievements: WL_PROFILE.achievements,
        log: WL_PROFILE.LOG,
        modes: { coop: { name: 'Co-op' }, friends: { name: 'One phone' }, online: { name: 'Online' }, computer: { name: 'Solo' } },
        onChange: (what) => { if (what === 'me' || what === 'import') paintMe(); },
    });
    paintMe();
}
function paintMe() {
    const b = document.getElementById('meBtn');
    if (b && window.Profile) b.innerHTML = Profile.avatarSVG(Profile.avatar, 26) + '<span>My stats</span>';
}
// The game log (kit 2.0) follows the phase: opens the record, or carries it on after a reload (repeats are ignored).
// Only a co-op game can be a challenge game: with two teams on one phone nobody's win is "mine".
function isChal() { return !!window.Profile && isCoop() && gameState.phase !== GamePhase.MENU && Profile.isChallenge(); }
function logSync() {
    if (!window.Profile || !window.WL_PROFILE) return;
    try {
        const G = gameState, over = G.phase === GamePhase.GAME_OVER, all = G.teams[0].players.length + G.teams[1].players.length;
        if (G.mode === 'online') {
            const s = window.WLNet && WLNet.snap;
            if (over || !s || !s.pub || !(G.myTeam >= 0)) return;
            const first = G.roundHistory.length ? G.roundHistory[0].team : G.activeTeamIndex;
            Profile.begin({ slot: 'online', key: s.code, mode: 'online', players: all, seat: first === G.myTeam ? 1 : 2, variant: 'To ' + G.targetScore });
            return;
        }
        let room = null; try { room = localStorage.getItem('online.wavelength'); } catch (e) { /* blocked */ }
        if (!room) Profile.settle(false, 'online');
        if (G.phase === GamePhase.MENU) { Profile.settle(false); return; }
        if (over || G.recorded) return;
        const coop = isCoop();
        Profile.begin({ key: String(G.id || 'old'), mode: coop ? 'coop' : 'friends', players: coop ? G.teams[0].players.length : all, variant: coop ? (opts.timer ? opts.timer + ' s timer' : 'No timer') : 'To ' + G.targetScore, challenge: G.id && coop ? undefined : false });
    } catch (e) { /* stats never break the game */ }
}
// Called once when a game ends (the recorded flag stops a second count; online, the open record does)
function onGameOver(winner) {
    if (!window.Profile || !window.WL_PROFILE) return;
    if (gameState.mode === 'online' ? !Profile.openGame('online') : gameState.recorded) return;
    gameState.recorded = true;
    const winnerTeam = gameState.teams.indexOf(winner), online = gameState.mode === 'online';
    const finalScores = gameState.teams.map(t => t.score);
    const result = WL_PROFILE.resultFromGame({
        mode: gameState.mode || 'friends',
        // a co-op bullseye scores 3 but is still a bullseye for the achievements
        rounds: gameState.roundHistory.map(r => ({ team: r.team, points: r.pointsAwarded && r.pointsAwarded.bull ? { ...r.pointsAwarded, activeTeam: 4 } : r.pointsAwarded })),
        finalScores,
        winnerTeam,
        myTeam: gameState.myTeam,
        coop: isCoop(),
    });
    if (isCoop()) { result.mode = 'coop'; result.won = WL_COOP.rating(finalScores[0]).won; } // 16 or more wins
    result.log = Object.assign(WL_PROFILE.details({ rounds: gameState.roundHistory.map(r => ({ team: r.team, points: r.pointsAwarded, targetAngle: r.targetAngle, guessAngle: r.guessAngle })), finalScores, myTeam: gameState.myTeam, coop: isCoop() }), online ? { slot: 'online' } : {});
    Profile.recordResult(result);
}

function setupFx() {
    if (!window.FX) return;
    FX.init({ game: 'wavelength', accent: '#00d9ff' });
    // a soft detent click as the needle passes each of the 20 sections
    FX.define('dialTick', k => { k.tone({ f: 2400, f2: 1800, dur: 0.018, vol: 0.12, type: 'triangle' }); k.noise({ f: 5000, filter: 'highpass', dur: 0.012, vol: 0.08 }); }, 'moves');
    // the shutter sliding open
    FX.define('shutter', k => { k.noise({ f: 500, f2: 2200, filter: 'bandpass', q: 1.2, dur: 0.9, a: 0.25, vol: 0.35 }); k.tone({ f: 140, f2: 90, dur: 0.25, at: 0.85, vol: 0.4 }); }, 'moves');
}

function renderSettingsSheet() {
    const inGame = gameState.phase !== GamePhase.MENU && gameState.phase !== GamePhase.GAME_OVER;
    const body = document.getElementById('settingsBody');
    body.innerHTML = (inGame ? '<div class="set-row"><span class="lab">This game</span><button class="btn btn-small btn-dialog-cancel" id="endGameBtn">End game</button></div>' : '') +
        '<div class="set-row"><span class="lab">Rules</span><button class="btn btn-small btn-dialog-cancel" onclick="closeSheet(\'settingsSheet\');openSheet(\'rulesSheet\')">How to play</button></div>' +
        '<h4 class="set-h">Game</h4><div class="fx-set" id="gameSet">' +
        `<div class="set-row fx-row${inGame ? ' dim' : ''}"><span class="fx-lab"><label for="optCoop">Co-op</label><button type="button" class="q" aria-label="What is co-op?" aria-expanded="false" data-why="whyCoop">?</button></span><label class="switch"><input type="checkbox" id="optCoop"${opts.coop ? ' checked' : ''}${inGame ? ' disabled' : ''}><span></span></label></div>` +
        '<div class="fx-why" id="whyCoop" hidden>Everyone plays as one team through 7 cards, with no left/right call. A bullseye scores 3 and adds a card. 16+ wins. One phone only; set it before a game.</div>' +
        '<div class="set-row fx-row"><span class="fx-lab"><span>Guess timer</span><button type="button" class="q" aria-label="What does the timer do?" aria-expanded="false" data-why="whyTimer">?</button></span><div class="seg" role="group" aria-label="Guess timer">' +
        TIMER_CHOICES.map(s => `<button type="button" data-timer="${s}" aria-pressed="${opts.timer === s}">${s ? s + 's' : 'Off'}</button>`).join('') + '</div></div>' +
        '<div class="fx-why" id="whyTimer" hidden>The guessing team gets this long to turn the dial; at 0 the guess locks where it is. One phone only.</div>' +
        '</div>' +
        '<h4 class="set-h">Sound &amp; effects</h4><div id="fxSet"></div>' +
        `<p class="set-foot">Build ${BUILD}</p>`;
    if (window.FX) FX.renderSettings(document.getElementById('fxSet'));
    const gs = document.getElementById('gameSet');
    gs.addEventListener('change', (e) => {
        if (e.target.id === 'optCoop') { opts.coop = e.target.checked; saveOpts(); applyCoopMenu(); }
    });
    gs.addEventListener('click', (e) => {
        const t = e.target;
        if (t.dataset && t.dataset.timer != null) {
            opts.timer = +t.dataset.timer; saveOpts();
            gs.querySelectorAll('[data-timer]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
        } else if (t.dataset && t.dataset.why) {
            const w = document.getElementById(t.dataset.why);
            w.hidden = !w.hidden; t.setAttribute('aria-expanded', String(!w.hidden));
        }
    });
    const end = document.getElementById('endGameBtn');
    if (end) end.addEventListener('click', () => {
        // a challenge game says what quitting costs; otherwise two taps, so a stray tap can't end the game
        const o = window.Profile && Profile.openGame('g');
        if (o && o.c) { Profile.confirmQuit('g').then(y => { if (y) { closeSheet('settingsSheet'); endGameToMenu(); } }); return; }
        if (end.dataset.armed) { closeSheet('settingsSheet'); endGameToMenu(); return; }
        end.dataset.armed = '1';
        end.textContent = 'Tap again to end';
    });
}
function openSettings() { renderSettingsSheet(); openSheet('settingsSheet'); }
// Co-op on: the menu shows one team and "Co-op · 7 cards" in place of "Play to"
function applyCoopMenu() {
    document.getElementById('menuScreen').classList.toggle('coop', opts.coop);
}
function endGameToMenu() {
    if (typeof onEndGame === 'function' && onEndGame() === false) return;
    goToMenu();
}

function init() {
    setupFx();
    setupProfile();
    setupEventListeners();
    resizeCanvas();
    renderCardManager();
    restoreSetup();
    applyCoopMenu();
    if (!resumeGame()) showScreen('menuScreen');
    logSync();
    if (window.PWA) PWA.safeToReload = () =>
        (gameState.phase === GamePhase.MENU || gameState.phase === GamePhase.GAME_OVER) && gameState.mode !== 'online' &&
        !document.querySelector('.sheet-backdrop.open, .app-dialog-backdrop, .pf-ov') &&
        !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
}

window.addEventListener('DOMContentLoaded', init);
