"use client";

import { useEffect, useMemo, useState } from "react";

type Category = { id: string; name: string; suggested?: boolean };
type Player = { id: string; name: string };
type AnswerState = "approved" | "vetoed" | "duplicate";
type Round = { letter: string; answers: Record<string, Record<string, string>>; decisions: Record<string, AnswerState> };
type Phase = "lobby" | "playing" | "review" | "results";

const DEFAULTS: Category[] = [
  { id: "name", name: "Nombre" }, { id: "surname", name: "Apellido" },
  { id: "place", name: "Ciudad o país" }, { id: "animal", name: "Animal" },
  { id: "fruit", name: "Fruta o vegetal" }, { id: "color", name: "Color" }, { id: "thing", name: "Cosa" },
];
const SUGGESTIONS: Category[] = [
  { id: "job", name: "Profesión u oficio", suggested: true }, { id: "body", name: "Parte del cuerpo", suggested: true },
  { id: "verb", name: "Verbo o acción", suggested: true }, { id: "clothing", name: "Prenda de vestir", suggested: true },
  { id: "house", name: "Parte de la casa", suggested: true }, { id: "car", name: "Parte de carro", suggested: true },
  { id: "artist", name: "Artista", suggested: true }, { id: "movie", name: "Película o serie", suggested: true },
  { id: "food", name: "Comida", suggested: true }, { id: "brand", name: "Marca comercial", suggested: true },
];
const ALPHABET = "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ".split("");
const initialRoom = "DEMO";
const uid = () => Math.random().toString(36).slice(2, 9);
const normalize = (value: string) => value.trim().toLocaleLowerCase("es");

export default function Home() {
  const [phase, setPhase] = useState<Phase>("lobby");
  const [roomName, setRoomName] = useState("La sala de los amigos");
  const [players, setPlayers] = useState<Player[]>([{ id: "host", name: "Tú" }, { id: "guest", name: "Amiga" }]);
  const [newPlayer, setNewPlayer] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>(DEFAULTS.map((c) => c.id));
  const [customCategories, setCustomCategories] = useState<Category[]>([]);
  const [customName, setCustomName] = useState("");
  const [letters, setLetters] = useState<string[]>(ALPHABET);
  const [roundCount, setRoundCount] = useState(5);
  const [mode, setMode] = useState<"manual" | "automatic">("manual");
  const [duration, setDuration] = useState(90);
  const [roundNumber, setRoundNumber] = useState(1);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [activePlayer, setActivePlayer] = useState("host");
  const [seconds, setSeconds] = useState(90);
  const [toast, setToast] = useState("");
  const activeCategories = useMemo(() => [...DEFAULTS, ...SUGGESTIONS, ...customCategories].filter((c) => selectedCategories.includes(c.id)), [selectedCategories, customCategories]);
  const currentRound = rounds[rounds.length - 1];

  useEffect(() => {
    if (phase !== "playing" || mode !== "automatic") return;
    const timer = window.setInterval(() => setSeconds((s) => {
      if (s <= 1) { window.clearInterval(timer); setPhase((p) => p === "playing" ? "review" : p); return 0; }
      return s - 1;
    }), 1000);
    return () => window.clearInterval(timer);
  }, [phase, mode, roundNumber]);

  function message(text: string) { setToast(text); window.setTimeout(() => setToast(""), 2600); }
  function toggleCategory(id: string) { setSelectedCategories((v) => v.includes(id) ? v.filter((x) => x !== id) : [...v, id]); }
  function toggleLetter(letter: string) { setLetters((v) => v.includes(letter) ? v.filter((x) => x !== letter) : [...v, letter]); }
  function addPlayer() {
    const name = newPlayer.trim();
    if (!name) return;
    if (players.some((p) => normalize(p.name) === normalize(name))) { message("Ese nombre ya está en la sala."); return; }
    setPlayers((v) => [...v, { id: uid(), name: name.slice(0, 24) }]); setNewPlayer("");
  }
  function addCustomCategory() {
    const name = customName.trim().replace(/\s+/g, " ");
    const all = [...DEFAULTS, ...SUGGESTIONS, ...customCategories];
    if (!name) return;
    if (all.some((c) => normalize(c.name) === normalize(name))) { message("Esa categoría ya existe."); return; }
    const category = { id: uid(), name: name.slice(0, 32) };
    setCustomCategories((v) => [...v, category]); setSelectedCategories((v) => [...v, category.id]); setCustomName("");
  }
  function startGame() {
    if (players.length < 2) { message("Invita al menos a otra persona para comenzar."); return; }
    if (!activeCategories.length) { message("Activa al menos una categoría."); return; }
    if (!letters.length) { message("Selecciona al menos una letra."); return; }
    const letter = letters[Math.floor(Math.random() * letters.length)];
    setRounds([{ letter, answers: {}, decisions: {} }]); setRoundNumber(1); setSeconds(duration); setPhase("playing");
  }
  function updateAnswer(playerId: string, categoryId: string, value: string) {
    setRounds((all) => all.map((round, i) => i === all.length - 1 ? { ...round, answers: { ...round.answers, [playerId]: { ...round.answers[playerId], [categoryId]: value.slice(0, 60) } } } : round));
  }
  function closeRound() { setPhase((p) => p === "playing" ? "review" : p); }
  function stopRound() {
    const incomplete = activeCategories.some((c) => !(currentRound?.answers[activePlayer]?.[c.id] ?? "").trim());
    if (incomplete) { message("Completa todas las categorías antes de presionar Stop."); return; }
    closeRound();
  }
  function setDecision(playerId: string, categoryId: string, decision: AnswerState) {
    setRounds((all) => all.map((round, i) => i === all.length - 1 ? { ...round, decisions: { ...round.decisions, [`${playerId}:${categoryId}`]: decision } } : round));
  }
  function scoreFor(playerId: string, round: Round) {
    return activeCategories.reduce((sum, cat) => {
      const answer = round.answers[playerId]?.[cat.id]?.trim() ?? "";
      if (!answer || (round.decisions[`${playerId}:${cat.id}`] ?? "approved") === "vetoed") return sum;
      const same = players.filter((p) => round.answers[p.id]?.[cat.id]?.trim() && normalize(round.answers[p.id][cat.id]) === normalize(answer) && (round.decisions[`${p.id}:${cat.id}`] ?? "approved") !== "vetoed");
      const valid = players.filter((p) => (round.answers[p.id]?.[cat.id] ?? "").trim() && (round.decisions[`${p.id}:${cat.id}`] ?? "approved") !== "vetoed");
      return sum + (valid.length === 1 ? 200 : same.length > 1 ? 50 : 100);
    }, 0);
  }
  const totals = players.map((p) => ({ ...p, score: rounds.reduce((n, round) => n + scoreFor(p.id, round), 0) })).sort((a, b) => b.score - a.score);
  const roundScores = currentRound ? players.map((p) => ({ ...p, score: scoreFor(p.id, currentRound) })).sort((a, b) => b.score - a.score) : [];
  const roomPin = initialRoom;

  return <main className="app-shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">P</span> ParaYA</a><div className="top-right"><span className="online-dot" /> Sala privada <button className="avatar" title="Tu perfil">T</button></div></header>
    <div className="layout">
      <section className="main-column">
        <div className="eyebrow"><span className="sparkle">✳</span> EL JUEGO DE SIEMPRE, COMO NUNCA</div>
        {phase === "lobby" ? <>
          <div className="hero"><h1>Una letra.<br /><em>Mil recuerdos.</em></h1><p>Reúne a tus amigos y que gane quien tenga la respuesta más ingeniosa.</p></div>
          <div className="room-banner"><div className="room-icon">✦</div><div className="room-copy"><span>ESTÁS EN LA SALA</span><strong>{roomName}</strong></div><div className="pin-block"><span>PIN DE DEMOSTRACIÓN</span><strong>{roomPin}</strong></div><button className="share-button" onClick={() => navigator.clipboard?.writeText(roomPin).then(() => message("PIN copiado. La demo solo funciona en esta pestaña."))}>↗ <span>Copiar PIN</span></button></div>
          <section className="card players-card"><div className="section-head"><div><span className="step-label">01 — ANTES DE JUGAR</span><h2>La mesa está lista</h2></div><span className="count-pill">{players.length} jugadores</span></div><div className="player-list">{players.map((p, i) => <div className="player-row" key={p.id}><div className={`player-avatar avatar-${i % 5}`}>{p.name.slice(0, 1).toUpperCase()}</div><input className="player-name-input" aria-label={`Nombre de ${p.name}`} value={p.name} maxLength={24} onChange={(e) => setPlayers((all) => all.map((item) => item.id === p.id ? { ...item, name: e.target.value } : item))} />{p.id === "host" && <span className="host-pill">ANFITRIÓN</span>}<span className="ready-check">✓</span></div>)}</div><div className="add-player"><span>＋</span><input value={newPlayer} onChange={(e) => setNewPlayer(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addPlayer()} placeholder="Añade un nombre para la demo local" maxLength={24} /><button onClick={addPlayer}>Añadir</button></div><p className="demo-note">Demo local: agrega participantes para probar la partida en este navegador.</p></section>
          <section className="card setup-card"><div className="section-head"><div><span className="step-label">02 — PREPARA LA PARTIDA</span><h2>Reglas a tu manera</h2></div></div>
            <label className="field-label" htmlFor="room-name">Nombre de la sala</label><input id="room-name" className="text-field" value={roomName} onChange={(e) => setRoomName(e.target.value.slice(0, 32))} maxLength={32} />
            <div className="setting-grid"><div><label className="field-label" htmlFor="round-count">Número de rondas</label><div className="stepper"><button aria-label="Menos rondas" onClick={() => setRoundCount((n) => Math.max(2, n - 1))}>−</button><strong id="round-count">{roundCount}</strong><button aria-label="Más rondas" onClick={() => setRoundCount((n) => Math.min(10, n + 1))}>＋</button></div><small>Entre 2 y 10 rondas</small></div><div><span className="field-label">Modo de juego</span><div className="mode-switch"><button className={mode === "manual" ? "selected" : ""} onClick={() => setMode("manual")}>Manual</button><button className={mode === "automatic" ? "selected" : ""} onClick={() => setMode("automatic")}>Con tiempo</button></div>{mode === "automatic" && <div className="duration-control"><input type="number" min={30} max={300} value={duration} onChange={(e) => setDuration(Math.max(30, Math.min(300, Number(e.target.value))))} /><span>segundos</span></div>}</div></div>
            <div className="subhead"><div><span className="field-label">Categorías</span><p>Elige las que quieras para esta partida.</p></div><span className="count-pill">{activeCategories.length} activas</span></div>
            <div className="category-grid">{[...DEFAULTS, ...SUGGESTIONS].map((c) => <button key={c.id} className={`category-chip ${selectedCategories.includes(c.id) ? "checked" : ""}`} onClick={() => toggleCategory(c.id)}><span>{selectedCategories.includes(c.id) ? "✓" : "+"}</span>{c.name}</button>)}{customCategories.map((c) => <button key={c.id} className={`category-chip ${selectedCategories.includes(c.id) ? "checked" : ""}`} onClick={() => toggleCategory(c.id)}><span>{selectedCategories.includes(c.id) ? "✓" : "+"}</span>{c.name}</button>)}</div>
            <div className="custom-row"><input className="text-field" value={customName} onChange={(e) => setCustomName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCustomCategory()} placeholder="Añadir categoría personalizada" maxLength={32} /><button className="outline-button" onClick={addCustomCategory}>＋ Añadir</button></div>
            <div className="subhead letters-head"><div><span className="field-label">Letras disponibles</span><p>También puedes jugar con la Ñ.</p></div><button className="text-button" onClick={() => setLetters(letters.length === ALPHABET.length ? [] : [...ALPHABET])}>{letters.length === ALPHABET.length ? "Ninguna" : "Todas"}</button></div>
            <div className="letter-grid">{ALPHABET.map((letter) => <button key={letter} className={letters.includes(letter) ? "letter selected" : "letter"} onClick={() => toggleLetter(letter)}>{letter}</button>)}</div>
          </section>
          <button className="primary-button start-button" onClick={startGame}>Empezar partida <span>→</span></button><p className="privacy-note">🔒 En esta demo, los datos viven solo en esta pestaña.</p>
        </> : <>
          <div className="game-heading"><div><span className="step-label">{phase === "playing" ? "EN JUEGO" : phase === "review" ? "REVISIÓN DEL ANFITRIÓN" : "RESULTADOS"} · RONDA {roundNumber} DE {roundCount}</span><h1>{phase === "playing" ? <>¡Piensa rápido,<br /><em>la letra es...</em></> : phase === "review" ? <>Revisemos<br /><em>las respuestas.</em></> : <>¡Buena partida,<br /><em>equipo!</em></>}</h1></div><div className="letter-card"><span>LETRA</span><strong>{currentRound?.letter}</strong></div></div>
          {phase === "playing" && <section className="card game-card"><div className="play-toolbar"><div><span className="field-label">Respondiendo como</span><select value={activePlayer} onChange={(e) => setActivePlayer(e.target.value)}>{players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>{mode === "automatic" && <div className="timer"><span>TIEMPO</span><strong>00:{String(seconds).padStart(2, "0")}</strong></div>}</div><p className="hint">Escribe una respuesta por categoría que empiece con <b>{currentRound?.letter}</b>.</p><div className="answer-list">{activeCategories.map((cat, i) => <label className="answer-row" key={cat.id}><span className="answer-index">{String(i + 1).padStart(2, "0")}</span><span className="answer-name">{cat.name}</span><input value={currentRound?.answers[activePlayer]?.[cat.id] ?? ""} onChange={(e) => updateAnswer(activePlayer, cat.id, e.target.value)} placeholder={`Una palabra con ${currentRound?.letter}...`} autoComplete="off" /></label>)}</div><button className="stop-button" onClick={stopRound}>✋ ¡STOP!</button><p className="stop-hint">Cuando termines todas tus respuestas, detén la ronda.</p></section>}
          {phase === "review" && <section className="card review-card"><div className="review-top"><div><span className="step-label">VALIDACIÓN</span><h2>Revisa cada respuesta</h2></div><span className="host-pill">SOLO ANFITRIÓN</span></div><p className="hint">Aprueba, veta o marca como duplicada cada respuesta. Las tildes y la Ñ se conservan al comparar.</p>{activeCategories.map((cat) => <div className="review-category" key={cat.id}><h3>{cat.name}</h3>{players.map((p) => { const value = currentRound?.answers[p.id]?.[cat.id] ?? ""; const decision = currentRound?.decisions[`${p.id}:${cat.id}`] ?? "approved"; return <div className={`review-answer ${decision}`} key={p.id}><div><strong>{value || "Sin respuesta"}</strong><small>{p.name}</small></div>{value && <div className="decision-buttons"><button title="Aprobar" onClick={() => setDecision(p.id, cat.id, "approved")}>✓</button><button title="Marcar duplicada" onClick={() => setDecision(p.id, cat.id, "duplicate")}>≋</button><button title="Vetar" onClick={() => setDecision(p.id, cat.id, "vetoed")}>×</button></div>}</div>})}</div>)}<button className="primary-button" onClick={() => setPhase("results")}>Terminar revisión <span>→</span></button></section>}
          {phase === "results" && <section className="card results-card"><span className="step-label">RONDA {roundNumber}</span><h2>Clasificación de la ronda</h2>{roundScores.map((p, i) => <div className="score-row" key={p.id}><span className="place-number">{i > 0 && p.score === roundScores[i - 1].score ? i : i + 1}</span><span className={`player-avatar avatar-${i % 5}`}>{p.name.slice(0, 1).toUpperCase()}</span><strong>{p.name}</strong><span className="score-value">{p.score} <small>pts</small></span></div>)}<span className="step-label total-label">ACUMULADO DE LA PARTIDA</span>{totals.map((p, i) => <div className="score-row" key={`total-${p.id}`}><span className="place-number">{i > 0 && p.score === totals[i - 1].score ? i : i + 1}</span><span className={`player-avatar avatar-${i % 5}`}>{p.name.slice(0, 1).toUpperCase()}</span><strong>{p.name}</strong><span className="score-value">{p.score} <small>pts</small></span></div>)}<div className="result-actions">{roundNumber < roundCount ? <button className="primary-button" onClick={() => { const letter = letters[Math.floor(Math.random() * letters.length)]; setRounds((v) => [...v, { letter, answers: {}, decisions: {} }]); setRoundNumber((n) => n + 1); setSeconds(duration); setPhase("playing"); }}>Siguiente ronda <span>→</span></button> : <button className="outline-button" onClick={() => { setPhase("lobby"); setRounds([]); }}>Nueva partida</button>}</div><button className="text-button" onClick={() => setPhase("review")}>Volver a revisar esta ronda</button></section>}
        </>}
      </section>
      <aside className="side-column"><section className="side-card side-how"><span className="side-icon">✳</span><span className="step-label">¿CÓMO SE JUEGA?</span><h3>Las reglas<br />son simples.</h3><div className="how-row"><span>1</span><p>Sale una letra al azar.</p></div><div className="how-row"><span>2</span><p>Completa cada categoría.</p></div><div className="how-row"><span>3</span><p>Di STOP y validen juntos.</p></div><div className="points-box"><strong>200</strong><div><b>puntos</b><small>Si eres el único que respondió.</small></div></div><div className="points-box"><strong>100</strong><div><b>puntos</b><small>Respuesta única entre varios.</small></div></div><div className="points-box"><strong>50</strong><div><b>puntos</b><small>Respuesta duplicada aprobada.</small></div></div></section><section className="side-card side-note"><div className="note-icon">☼</div><div><strong>Un espacio seguro<br />para jugar bonito.</strong><p>Las respuestas se revisan entre todos y el anfitrión cuida que las reglas sean justas.</p></div></section><div className="footer-links"><span>Hecho para jugar juntos.</span><a href="#">Ayuda</a><a href="#">Privacidad</a></div></aside>
    </div>{toast && <div role="status" className="toast">{toast}</div>}
  </main>;
}
