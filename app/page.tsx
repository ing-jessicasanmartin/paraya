"use client";

import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

type Category = { id: string; name: string; suggested?: boolean };
type Player = { id: string; name: string; isHost: boolean; userId: string };
type AnswerState = "approved" | "vetoed" | "duplicate";
type Round = { letter: string; answers: Record<string, Record<string, string>>; decisions: Record<string, AnswerState> };
type Phase = "entry" | "lobby" | "countdown" | "spinning" | "playing" | "stop-reveal" | "review" | "results" | "podium";
type RoomSession = { id: string; pin: string; host_user_id: string; room_name: string; game_state: Record<string, unknown> };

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
const DEFAULT_LETTERS = "ABCDEFIJLMNOPRSTVYZ".split("");
const uid = () => Math.random().toString(36).slice(2, 9);
const normalize = (value: string) => value.trim().toLocaleLowerCase("es");

function prepareReviewRound(round: Round, players: Player[], categories: Category[]): Round {
  const counts = new Map<string, number>();
  for (const category of categories) {
    for (const player of players) {
      const answer = round.answers[player.id]?.[category.id]?.trim() ?? "";
      if (answer) {
        const normalized = normalize(answer);
        counts.set(`${category.id}:${normalized}`, (counts.get(`${category.id}:${normalized}`) ?? 0) + 1);
      }
    }
  }

  const decisions: Record<string, AnswerState> = {};
  for (const category of categories) {
    for (const player of players) {
      const answer = round.answers[player.id]?.[category.id]?.trim() ?? "";
      const key = `${player.id}:${category.id}`;
      if (!answer) decisions[key] = "vetoed";
      else if ((counts.get(`${category.id}:${normalize(answer)}`) ?? 0) > 1) decisions[key] = "duplicate";
      else decisions[key] = "approved";
    }
  }
  return { ...round, decisions };
}

function updateReviewAnswer(round: Round, players: Player[], playerId: string, categoryId: string, value: string): Round {
  const answers = { ...round.answers, [playerId]: { ...round.answers[playerId], [categoryId]: value.slice(0, 60) } };
  const counts = new Map<string, number>();
  for (const player of players) {
    const answer = answers[player.id]?.[categoryId]?.trim() ?? "";
    if (answer) {
      const normalized = normalize(answer);
      counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
    }
  }
  const decisions = { ...round.decisions };
  for (const player of players) {
    const key = `${player.id}:${categoryId}`;
    const answer = answers[player.id]?.[categoryId]?.trim() ?? "";
    if (!answer) decisions[key] = "vetoed";
    else if (player.id === playerId) decisions[key] = (counts.get(normalize(answer)) ?? 0) > 1 ? "duplicate" : "approved";
    else if (decisions[key] !== "vetoed") decisions[key] = (counts.get(normalize(answer)) ?? 0) > 1 ? "duplicate" : decisions[key] === "duplicate" ? "approved" : decisions[key] ?? "approved";
  }
  return { ...round, answers, decisions };
}

export default function Home() {
  const [phase, setPhase] = useState<Phase>("entry");
  const [roomName, setRoomName] = useState("La sala de los amigos");
  const [players, setPlayers] = useState<Player[]>([]);
  const [playerName, setPlayerName] = useState("");
  const [joinPin, setJoinPin] = useState("");
  const [entryMode, setEntryMode] = useState<"create" | "join">("create");
  const [activeRoom, setActiveRoom] = useState<RoomSession | null>(null);
  const [playerId, setPlayerId] = useState("");
  const [isHost, setIsHost] = useState(false);
  const [connectionBusy, setConnectionBusy] = useState(false);
  const [connectionError, setConnectionError] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  const [stoppingRound, setStoppingRound] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<string[]>(DEFAULTS.map((c) => c.id));
  const [customCategories, setCustomCategories] = useState<Category[]>([]);
  const [customName, setCustomName] = useState("");
  const [letters, setLetters] = useState<string[]>(DEFAULT_LETTERS);
  const [roundCount, setRoundCount] = useState(5);
  const [mode, setMode] = useState<"manual" | "automatic">("manual");
  const [duration, setDuration] = useState(90);
  const [durationDraft, setDurationDraft] = useState("90");
  const [roundNumber, setRoundNumber] = useState(1);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [seconds, setSeconds] = useState(90);
  const [toast, setToast] = useState("");
  const [invitePromptOpen, setInvitePromptOpen] = useState(false);
  const [guestWaitingDismissed, setGuestWaitingDismissed] = useState(false);
  const [roomCancelledNotice, setRoomCancelledNotice] = useState(false);
  const [infoDialog, setInfoDialog] = useState<"help" | "privacy" | null>(null);
  const [stopIncompleteNotice, setStopIncompleteNotice] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareLink, setShareLink] = useState("");
  const [inviteCopied, setInviteCopied] = useState(false);
  const [spinningLetters, setSpinningLetters] = useState<string[]>([]);
  const [spinStartAt, setSpinStartAt] = useState(0);
  const [countdownSeconds, setCountdownSeconds] = useState(5);
  const [pendingLetter, setPendingLetter] = useState("");
  const [pendingRoundKind, setPendingRoundKind] = useState<"new" | "next">("new");
  const [spinInMotion, setSpinInMotion] = useState(false);
  const [spinSettled, setSpinSettled] = useState(false);
  const persistedState = useRef("");
  const answerTimers = useRef(new Map<string, number>());
  const leavingRoom = useRef(false);
  const reviewWrites = useRef(new Set<Promise<boolean>>());
  const reviewWriteQueue = useRef<Promise<boolean>>(Promise.resolve(true));
  const reviewWriteFailures = useRef(new Set<string>());
  const activeCategories = useMemo(() => [...DEFAULTS, ...SUGGESTIONS, ...customCategories].filter((c) => selectedCategories.includes(c.id)), [selectedCategories, customCategories]);
  const currentRound = rounds[rounds.length - 1];
  const sharedGameState = useMemo(() => ({
    phase,
    selectedCategories,
    customCategories,
    letters,
    roundCount,
    mode,
    duration,
    roundNumber,
    pendingLetter,
    pendingRoundKind,
    spinningLetters,
    spinStartAt,
    rounds: rounds.map((round) => ({ letter: round.letter, decisions: round.decisions })),
  }), [phase, selectedCategories, customCategories, letters, roundCount, mode, duration, roundNumber, pendingLetter, pendingRoundKind, spinningLetters, spinStartAt, rounds]);

  async function loadRoom(roomId: string, currentPlayerId: string) {
    if (!supabase) return;
    leavingRoom.current = false;
    const [{ data: roomData, error: roomError }, { data: playerRows, error: playersError }] = await Promise.all([
      supabase.from("game_rooms").select("*").eq("id", roomId).single(),
      supabase.from("game_players").select("id,user_id,display_name,is_host").eq("room_id", roomId).order("joined_at"),
    ]);
    if (roomError || playersError || !roomData || !playerRows) {
      setConnectionError(roomError?.message || playersError?.message || "No pudimos cargar la sala.");
      return;
    }
    const room = roomData as unknown as RoomSession;
    if (room.game_state?.phase === "cancelled") {
      window.localStorage.removeItem("paraya-room-session");
      const currentPlayer = playerRows.find((item) => item.id === currentPlayerId);
      if (currentPlayer && !currentPlayer.is_host) {
        setActiveRoom(room);
        setPlayerId(currentPlayer.id);
        setIsHost(false);
        setPlayerName(currentPlayer.display_name);
        setRoomName(room.room_name);
        setGuestWaitingDismissed(true);
        setPhase("lobby");
        setRoomCancelledNotice(true);
      } else {
        setActiveRoom(null);
        setPlayerId("");
        setIsHost(false);
        setPlayers([]);
        setRounds([]);
        setJoinPin("");
        setEntryMode("create");
        setPhase("entry");
      }
      return;
    }
    const roster: Player[] = playerRows.map((item) => ({ id: item.id, userId: item.user_id, name: item.display_name, isHost: item.is_host }));
    const self = roster.find((item) => item.id === currentPlayerId);
    if (!self) {
      setConnectionError("Tu jugador ya no pertenece a esta sala.");
      return;
    }

    const remote = room.game_state ?? {};
    const remotePhase = (remote.phase as Phase) || "lobby";
    const baseRounds = Array.isArray(remote.rounds) ? remote.rounds as Array<{ letter: string; decisions?: Record<string, AnswerState> }> : [];
    const loadedRounds: Round[] = baseRounds.map((round) => ({ letter: round.letter, answers: {}, decisions: round.decisions ?? {} }));
    const { data: answerRows } = await supabase.from("game_answers").select("round_number,player_id,category_id,answer,decision").eq("room_id", roomId);
    for (const answer of answerRows ?? []) {
      const round = loadedRounds[answer.round_number - 1];
      if (!round) continue;
      round.answers[answer.player_id] ??= {};
      round.answers[answer.player_id][answer.category_id] = answer.answer;
      const decisionKey = `${answer.player_id}:${answer.category_id}`;
      if (!Object.prototype.hasOwnProperty.call(round.decisions, decisionKey)) round.decisions[decisionKey] = answer.decision as AnswerState;
    }

    const nextSelected = Array.isArray(remote.selectedCategories) ? remote.selectedCategories as string[] : DEFAULTS.map((category) => category.id);
    const nextCustom = Array.isArray(remote.customCategories) ? remote.customCategories as Category[] : [];
    const nextLetters = Array.isArray(remote.letters) ? remote.letters as string[] : DEFAULT_LETTERS;
    const nextRoundCount = typeof remote.roundCount === "number" ? remote.roundCount : 5;
    const nextMode = remote.mode === "automatic" ? "automatic" : "manual";
    const nextDuration = typeof remote.duration === "number" ? remote.duration : 90;
    const nextRoundNumber = typeof remote.roundNumber === "number" ? remote.roundNumber : 1;
    const nextPendingLetter = typeof remote.pendingLetter === "string" ? remote.pendingLetter : "";
    const nextRoundKind = remote.pendingRoundKind === "next" ? "next" : "new";
    const nextSpinLetters = Array.isArray(remote.spinningLetters) ? remote.spinningLetters as string[] : [];
    const nextSpinStartAt = typeof remote.spinStartAt === "number" ? remote.spinStartAt : 0;
    const nextState = { phase: remotePhase, selectedCategories: nextSelected, customCategories: nextCustom, letters: nextLetters, roundCount: nextRoundCount, mode: nextMode, duration: nextDuration, roundNumber: nextRoundNumber, pendingLetter: nextPendingLetter, pendingRoundKind: nextRoundKind, spinningLetters: nextSpinLetters, spinStartAt: nextSpinStartAt, rounds: loadedRounds.map((round) => ({ letter: round.letter, decisions: round.decisions })) };

    persistedState.current = JSON.stringify(nextState);
    setActiveRoom(room);
    setPlayerId(self.id);
    setIsHost(self.isHost);
    setPlayerName(self.name);
    setPlayers(roster);
    setRoomName(room.room_name);
    setSelectedCategories(nextSelected);
    setCustomCategories(nextCustom);
    setLetters(nextLetters);
    setRoundCount(nextRoundCount);
    setMode(nextMode);
    setDuration(nextDuration);
    setDurationDraft(String(nextDuration));
    setRoundNumber(nextRoundNumber);
    setPendingLetter(nextPendingLetter);
    setPendingRoundKind(nextRoundKind);
    setSpinningLetters(nextSpinLetters.length ? nextSpinLetters : nextPendingLetter ? [...Array.from({ length: 28 }, () => nextLetters[Math.floor(Math.random() * nextLetters.length)] || nextPendingLetter), nextPendingLetter] : []);
    setSpinStartAt(nextSpinStartAt);
    setRounds(loadedRounds);
    setSeconds(nextDuration);
    setPhase(remotePhase);
    setConnectionError("");
    window.localStorage.setItem("paraya-room-session", JSON.stringify({ roomId, playerId: self.id }));
  }

  async function ensureAnonymousUser() {
    if (!supabase) throw new Error("Falta configurar Supabase. Revisa las variables de entorno.");
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (sessionData.session?.user) return sessionData.session.user.id;
    const { data, error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
    if (!data.user) throw new Error("No se pudo iniciar la sesión de jugador.");
    return data.user.id;
  }

  async function createRoom() {
    setConnectionBusy(true);
    setConnectionError("");
    try {
      await ensureAnonymousUser();
      const { data, error } = await supabase!.rpc("create_game_room", { p_room_name: roomName, p_player_name: playerName });
      if (error) throw error;
      const result = data as { room: { id: string }; player: { id: string } };
      await loadRoom(result.room.id, result.player.id);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "No pudimos crear la sala.");
    } finally { setConnectionBusy(false); }
  }

  async function joinRoom() {
    setConnectionBusy(true);
    setConnectionError("");
    try {
      await ensureAnonymousUser();
      const { data, error } = await supabase!.rpc("join_game_room", { p_pin: joinPin, p_player_name: playerName });
      if (error) throw error;
      const result = data as { room: { id: string }; player: { id: string } };
      await loadRoom(result.room.id, result.player.id);
    } catch (error) {
      setConnectionError(error instanceof Error ? error.message : "No pudimos unirnos a la sala.");
    } finally { setConnectionBusy(false); }
  }

  function clearRoomSession() {
    window.localStorage.removeItem("paraya-room-session");
    setActiveRoom(null);
    setPlayerId("");
    setIsHost(false);
    setPlayers([]);
    setRounds([]);
    setGuestWaitingDismissed(false);
    setRoomCancelledNotice(false);
    setPhase("entry");
  }

  async function leaveRoom() {
    const client = supabase;
    const room = activeRoom;
    if (room && !client) { message("No hay conexión para registrar tu salida. Inténtalo de nuevo."); return; }
    leavingRoom.current = true;
    if (client && room) {
      try {
        const { error } = await client.rpc("leave_game_room", { p_room_id: room.id });
        if (error) { leavingRoom.current = false; message(error.message); return; }
      } catch (error) {
        leavingRoom.current = false;
        message(error instanceof Error ? error.message : "No se pudo registrar tu salida de la sala.");
        return;
      }
    }
    clearRoomSession();
  }

  async function returnHomeAfterCancellation() {
    setRoomCancelledNotice(false);
    setJoinPin("");
    setEntryMode("create");
    setConnectionError("");
    clearRoomSession();
  }

  useEffect(() => {
    if (!roomCancelledNotice) return;
    const timer = window.setTimeout(() => void returnHomeAfterCancellation(), 5000);
    return () => window.clearTimeout(timer);
  }, [roomCancelledNotice]);

  async function cancelRoom() {
    if (!supabase || !activeRoom || !isHost || phase === "podium" || cancelBusy) return;
    setCancelBusy(true);
    leavingRoom.current = true;
    const { error } = await supabase.rpc("cancel_game_room", { p_room_id: activeRoom.id });
    setCancelBusy(false);
    if (error) { leavingRoom.current = false; message(error.message); return; }
    clearRoomSession();
    setConnectionError("");
    message("Sala cancelada.");
  }

  useEffect(() => {
    if (!supabase) {
      setConnectionError("Falta configurar la conexión de Supabase en .env.local.");
      return;
    }
    const pinFromLink = new URLSearchParams(window.location.search).get("pin");
    if (pinFromLink) { setJoinPin(pinFromLink.toUpperCase()); setEntryMode("join"); }
    const stored = window.localStorage.getItem("paraya-room-session");
    if (!stored) return;
    try {
      const session = JSON.parse(stored) as { roomId?: string; playerId?: string };
      if (session.roomId && session.playerId) void loadRoom(session.roomId, session.playerId);
    } catch { window.localStorage.removeItem("paraya-room-session"); }
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client || !activeRoom || !playerId) return;
    const channel = client.channel(`paraya-room-${activeRoom.id}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "game_rooms", filter: `id=eq.${activeRoom.id}` }, () => { if (!leavingRoom.current) void loadRoom(activeRoom.id, playerId); })
      .on("postgres_changes", { event: "*", schema: "public", table: "game_players", filter: `room_id=eq.${activeRoom.id}` }, async () => {
        const { data } = await client.from("game_players").select("id,user_id,display_name,is_host").eq("room_id", activeRoom.id).order("joined_at");
        if (data && !leavingRoom.current) {
          const roster = data.map((item) => ({ id: item.id, userId: item.user_id, name: item.display_name, isHost: item.is_host }));
          setPlayers(roster);
          const self = roster.find((item) => item.id === playerId);
          if (self) setIsHost(self.isHost);
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "game_answers", filter: `room_id=eq.${activeRoom.id}` }, async () => {
        // No aplicar actualizaciones remotas de respuestas mientras alguien escribe: una respuesta anterior
        // que llegue tarde podría reemplazar el texto más reciente que sigue en el campo local.
        if (phase !== "review") return;
        const { data } = await client.from("game_answers").select("player_id,category_id,answer,decision").eq("room_id", activeRoom.id).eq("round_number", roundNumber);
        if (!data) return;
        setRounds((all) => all.map((round, index) => {
          if (index !== roundNumber - 1) return round;
          const answers: Round["answers"] = {};
          const decisions: Round["decisions"] = { ...round.decisions };
          for (const row of data) {
            answers[row.player_id] ??= {};
            answers[row.player_id][row.category_id] = row.answer;
            const decisionKey = `${row.player_id}:${row.category_id}`;
            if (!Object.prototype.hasOwnProperty.call(decisions, decisionKey)) decisions[decisionKey] = row.decision as AnswerState;
          }
          return { ...round, answers: { ...round.answers, ...answers }, decisions };
        }));
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [activeRoom?.id, playerId, phase, roundNumber]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [phase, activeRoom?.id]);

  useEffect(() => {
    const client = supabase;
    if (!client || !activeRoom || !isHost || phase === "entry") return;
    const serialized = JSON.stringify(sharedGameState);
    if (serialized === persistedState.current) return;
    const timer = window.setTimeout(async () => {
      persistedState.current = serialized;
      const { error } = await client.rpc("update_game_room", { p_room_id: activeRoom.id, p_game_state: sharedGameState, p_room_name: roomName });
      if (error) message(error.message);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [activeRoom?.id, isHost, phase, roomName, sharedGameState]);

  useEffect(() => () => { for (const timer of answerTimers.current.values()) window.clearTimeout(timer); }, []);

  useEffect(() => {
    if (phase !== "countdown" || !spinStartAt) return;
    const updateCountdown = () => {
      const remaining = spinStartAt - Date.now();
      if (remaining <= 0) {
        setCountdownSeconds(0);
        setPhase("spinning");
        return;
      }
      setCountdownSeconds(Math.min(5, Math.ceil(remaining / 1000)));
    };
    updateCountdown();
    const interval = window.setInterval(updateCountdown, 100);
    const startTimer = window.setTimeout(() => {
      setCountdownSeconds(0);
      setPhase("spinning");
    }, Math.max(0, spinStartAt - Date.now()));
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(startTimer);
    };
  }, [phase, spinStartAt]);

  useEffect(() => {
    if (phase !== "spinning" || !pendingLetter) return;
    setSpinInMotion(false);
    setSpinSettled(false);
    const frame = window.requestAnimationFrame(() => setSpinInMotion(true));
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const spinDuration = reducedMotion ? 180 : 3350;
    const revealHold = 2600;
    const revealTimer = window.setTimeout(() => setSpinSettled(true), spinDuration);
    const timer = window.setTimeout(() => {
      const nextRound = { letter: pendingLetter, answers: {}, decisions: {} };
      setRounds((all) => pendingRoundKind === "new" ? [nextRound] : [...all, nextRound]);
      if (pendingRoundKind === "new") setRoundNumber(1);
      else setRoundNumber((number) => number + 1);
      setSeconds(duration);
      setPhase("playing");
    }, spinDuration + revealHold);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(revealTimer);
      window.clearTimeout(timer);
    };
  }, [phase, pendingLetter, pendingRoundKind, duration]);

  useEffect(() => {
    if (phase !== "stop-reveal") return;
    if (!isHost) return;
    const timer = window.setTimeout(() => void openReview(), 5200);
    return () => window.clearTimeout(timer);
  }, [phase, isHost, activeRoom?.id]);

  useEffect(() => {
    if (phase !== "results" || roundNumber < roundCount) return;
    const timer = window.setTimeout(() => setPhase("podium"), 4500);
    return () => window.clearTimeout(timer);
  }, [phase, roundNumber, roundCount]);

  useEffect(() => {
    if (phase !== "playing" || mode !== "automatic") return;
    if (seconds <= 0) {
      if (isHost) void stopRound(true);
      return;
    }
    const timer = window.setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [phase, mode, seconds, roundNumber, isHost]);

  function message(text: string) { setToast(text); window.setTimeout(() => setToast(""), 2600); }
  function openShareDialog() {
    if (!activeRoom) return;
    setShareLink(`${window.location.origin}/?pin=${activeRoom.pin}`);
    setInviteCopied(false);
    setShareDialogOpen(true);
  }
  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(shareLink);
      setInviteCopied(true);
      window.setTimeout(() => setInviteCopied(false), 2200);
    } catch {
      message("No se pudo copiar el enlace en este navegador.");
    }
  }
  async function shareInviteLink() {
    if (!navigator.share) { await copyInviteLink(); return; }
    try {
      await navigator.share({ title: `Únete a ${roomName}`, text: `Te invito a jugar ParaYA. PIN: ${roomPin}`, url: shareLink });
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") message("No se pudo abrir el menú para compartir.");
    }
  }
  function toggleCategory(id: string) { setSelectedCategories((v) => v.includes(id) ? v.filter((x) => x !== id) : [...v, id]); }
  function toggleLetter(letter: string) { setLetters((v) => v.includes(letter) ? v.filter((x) => x !== letter) : [...v, letter]); }
  async function renamePlayer(targetPlayerId: string, name: string) {
    const nextName = name.trim().slice(0, 24);
    const savedName = players.find((player) => player.id === targetPlayerId)?.name;
    if (!supabase || !targetPlayerId || !nextName || nextName === savedName) return;
    const { error } = await supabase.rpc("rename_game_player", { p_player_id: targetPlayerId, p_display_name: nextName });
    if (error) message(error.message);
    else {
      setPlayers((all) => all.map((player) => player.id === targetPlayerId ? { ...player, name: nextName } : player));
      if (targetPlayerId === playerId) setPlayerName(nextName);
    }
  }
  function addCustomCategory() {
    const name = customName.trim().replace(/\s+/g, " ");
    const all = [...DEFAULTS, ...SUGGESTIONS, ...customCategories];
    if (!name) return;
    if (all.some((c) => normalize(c.name) === normalize(name))) { message("Esa categoría ya existe."); return; }
    const category = { id: uid(), name: name.slice(0, 32) };
    setCustomCategories((v) => [...v, category]); setSelectedCategories((v) => [...v, category.id]); setCustomName("");
  }
  function spinForRound(kind: "new" | "next") {
    if (!isHost) return;
    const letter = letters[Math.floor(Math.random() * letters.length)];
    const reel = Array.from({ length: 28 }, () => letters[Math.floor(Math.random() * letters.length)]);
    reel.push(letter);
    setSpinningLetters(reel);
    setPendingLetter(letter);
    setPendingRoundKind(kind);
    setCountdownSeconds(5);
    setSpinStartAt(Date.now() + 5200);
    setSpinInMotion(false);
    setPhase("countdown");
  }
  function startGame() {
    if (!isHost) return;
    if (players.length < 2) { setInvitePromptOpen(true); return; }
    if (players.length > 20) { message("La sala admite un máximo de 20 jugadores."); return; }
    if (roundCount < 2 || roundCount > 10) { message("El número de rondas debe estar entre 2 y 10."); return; }
    if (!activeCategories.length) { message("Activa al menos una categoría."); return; }
    if (!letters.length) { message("Selecciona al menos una letra."); return; }
    if (mode === "automatic" && (duration < 30 || duration > 300)) { message("El cronómetro debe estar entre 30 y 300 segundos."); return; }
    spinForRound("new");
  }
  function updateAnswer(answerPlayerId: string, categoryId: string, value: string) {
    const answer = value.slice(0, 60);
    setRounds((all) => all.map((round, i) => i === all.length - 1 ? { ...round, answers: { ...round.answers, [answerPlayerId]: { ...round.answers[answerPlayerId], [categoryId]: answer } } } : round));
    const client = supabase;
    if (!client || !activeRoom || playerId !== answerPlayerId) return;
    const timerKey = `${answerPlayerId}:${categoryId}`;
    const previousTimer = answerTimers.current.get(timerKey);
    if (previousTimer) window.clearTimeout(previousTimer);
    const timer = window.setTimeout(async () => {
      answerTimers.current.delete(timerKey);
      const { error } = await client.rpc("save_game_answer", { p_room_id: activeRoom.id, p_round_number: roundNumber, p_player_id: answerPlayerId, p_category_id: categoryId, p_answer: answer });
      if (error) message(error.message);
    }, 250);
    answerTimers.current.set(timerKey, timer);
  }
  function closeRound() {
    setPhase((p) => p === "playing" ? "stop-reveal" : p);
  }
  async function stopRound(fromTimer = false) {
    const unansweredCategories = activeCategories.filter((category) => !(currentRound?.answers[playerId]?.[category.id] ?? "").trim());
    if (!fromTimer && unansweredCategories.length > 0) {
      setStopIncompleteNotice(true);
      return;
    }
    const client = supabase;
    if (!client || !activeRoom || phase !== "playing" || stoppingRound) return;
    setStoppingRound(true);
    try {
      for (const category of activeCategories) {
        const timerKey = `${playerId}:${category.id}`;
        const timer = answerTimers.current.get(timerKey);
        if (timer) window.clearTimeout(timer);
        answerTimers.current.delete(timerKey);
      }
      const saves = await Promise.all(activeCategories.map((category) => client.rpc("save_game_answer", {
        p_room_id: activeRoom.id,
        p_round_number: roundNumber,
        p_player_id: playerId,
        p_category_id: category.id,
        p_answer: currentRound?.answers[playerId]?.[category.id] ?? "",
      })));
      const failedSave = saves.find((result) => result.error)?.error;
      if (failedSave) throw failedSave;
      const { error } = await client.rpc("stop_game_round", { p_room_id: activeRoom.id });
      if (error && !error.message.includes("ya está detenida")) throw error;
      closeRound();
    } catch (error) {
      message(error instanceof Error ? error.message : "No se pudo detener la ronda.");
    } finally {
      setStoppingRound(false);
    }
  }
  async function openReview() {
    const client = supabase;
    if (!client || !activeRoom || !isHost || phase !== "stop-reveal") return;
    const reviewState = { ...sharedGameState, phase: "review" };
    const { error: updateError } = await client.rpc("update_game_room", { p_room_id: activeRoom.id, p_game_state: reviewState, p_room_name: roomName });
    if (updateError) { message(updateError.message); return; }
    setPhase("review");
    const { data, error } = await client.from("game_answers").select("round_number,player_id,category_id,answer,decision").eq("room_id", activeRoom.id).eq("round_number", roundNumber);
    if (error) { message(error.message); return; }
    const withAnswers = { ...(currentRound ?? { letter: "", answers: {}, decisions: {} }), answers: {} as Record<string, Record<string, string>>, decisions: {} as Record<string, AnswerState> };
    for (const row of data ?? []) {
      withAnswers.answers[row.player_id] ??= {};
      withAnswers.answers[row.player_id][row.category_id] = row.answer;
      withAnswers.decisions[`${row.player_id}:${row.category_id}`] = row.decision as AnswerState;
    }
    const reviewed = prepareReviewRound(withAnswers, players, activeCategories);
    setRounds((all) => all.map((round, index) => index === all.length - 1 ? reviewed : round));
  }
  function endGame() {
    if (!isHost) return;
    setRounds([]);
    setRoundNumber(1);
    setSeconds(duration);
    setSpinInMotion(false);
    setPhase("lobby");
  }
  function trackReviewWrite(key: string, write: () => Promise<boolean>) {
    const pending = reviewWriteQueue.current.then(write, write).catch((error: unknown) => {
      message(error instanceof Error ? error.message : "No se pudo guardar la revisión.");
      return false;
    }).then((saved) => {
      if (saved) reviewWriteFailures.current.delete(key);
      else reviewWriteFailures.current.add(key);
      return saved;
    });
    reviewWriteQueue.current = pending;
    const tracked = pending;
    reviewWrites.current.add(tracked);
    void tracked.finally(() => reviewWrites.current.delete(tracked));
  }
  function setDecision(decidedPlayerId: string, categoryId: string, decision: AnswerState) {
    setRounds((all) => all.map((round, i) => i === all.length - 1 ? { ...round, decisions: { ...round.decisions, [`${decidedPlayerId}:${categoryId}`]: decision } } : round));
    const client = supabase;
    const room = activeRoom;
    if (client && room && isHost) trackReviewWrite(`decision:${decidedPlayerId}:${categoryId}`, async () => {
      const { error } = await client.rpc("set_game_answer_decision", { p_room_id: room.id, p_round_number: roundNumber, p_player_id: decidedPlayerId, p_category_id: categoryId, p_decision: decision });
      if (error) message(error.message);
      return !error;
    });
  }
  function editReviewAnswer(answerPlayerId: string, categoryId: string, value: string) {
    if (!isHost) return;
    setRounds((all) => all.map((round, index) => index === all.length - 1 ? updateReviewAnswer(round, players, answerPlayerId, categoryId, value) : round));
  }
  async function saveReviewAnswer(answerPlayerId: string, categoryId: string, value: string) {
    const client = supabase;
    const round = rounds[rounds.length - 1];
    if (!client || !activeRoom || !isHost || !round) return false;
    const answer = value.trim().slice(0, 60);
    const reviewed = updateReviewAnswer(round, players, answerPlayerId, categoryId, answer);
    setRounds((all) => all.map((item, index) => index === all.length - 1 ? reviewed : item));
    const changedDecision = reviewed.decisions[`${answerPlayerId}:${categoryId}`] ?? "vetoed";
    const { error } = await client.rpc("host_edit_game_answer", {
      p_room_id: activeRoom.id,
      p_round_number: roundNumber,
      p_player_id: answerPlayerId,
      p_category_id: categoryId,
      p_answer: answer,
      p_decision: changedDecision,
    });
    if (error) { message(error.message); return false; }
    return true;
  }
  async function finishReview() {
    const results = await Promise.all([...reviewWrites.current]);
    if (results.some((saved) => !saved) || reviewWriteFailures.current.size > 0) {
      message("Hay cambios sin guardar. Inténtalo de nuevo antes de terminar la revisión.");
      return;
    }
    setPhase("results");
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
  const roomPin = activeRoom?.pin ?? "";
  const canInviteDuringGame = !!activeRoom && ["playing", "review", "results"].includes(phase);

  return <main className="app-shell">
    <header className="topbar"><a className="brand" href="#" aria-label="ParaYA — Juego Stop"><Image className="brand-logo" src="/logo-paraya.png" alt="Logo oficial de ParaYA" width={1000} height={548} priority /><span className="brand-tagline">Juego Stop</span></a><div className="top-right"><span className="online-dot" /> {activeRoom ? (isHost ? "Anfitrión" : "Jugador") : "Juego en línea"}{canInviteDuringGame && <button className="live-share-button" aria-label="Compartir invitación a la sala" title="Invitar jugadores" onClick={openShareDialog}><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4" /></svg></button>}{activeRoom && <button className="leave-room-button" onClick={() => void (isHost && phase !== "podium" ? cancelRoom() : leaveRoom())}>Salir</button>}<button className="avatar" title={playerName || "Tu perfil"}>{playerName.slice(0, 1).toUpperCase() || "•"}</button></div></header>
    <div className="layout">
      <section className="main-column">
        <div className="eyebrow">EL JUEGO DE SIEMPRE, COMO NUNCA</div>
        {phase === "entry" ? <>
          <div className="hero"><div className="hero-copy"><h1>Una letra.<br /><em>Mil recuerdos.</em></h1><p>Juega en tiempo real con tus amigos. Crea una sala o entra con su PIN.</p></div><div className="hero-mascot"><Image src="/personaje-paraya.png" alt="Personaje de ParaYA, listo para jugar Stop" width={700} height={923} priority className="mascot-image" /></div></div>
          <section className="card entry-card">
            <div className="entry-tabs"><button className={entryMode === "create" ? "selected" : ""} onClick={() => { setEntryMode("create"); setConnectionError(""); }}>Crear sala</button><button className={entryMode === "join" ? "selected" : ""} onClick={() => { setEntryMode("join"); setConnectionError(""); }}>Unirme con PIN</button></div>
            <label className="field-label" htmlFor="player-name">Tu nombre</label><input id="player-name" className="text-field" value={playerName} onChange={(event) => setPlayerName(event.target.value.slice(0, 24))} maxLength={24} placeholder="¿Cómo te llamas?" autoComplete="nickname" />
            {entryMode === "create" ? <><label className="field-label entry-label" htmlFor="new-room-name">Nombre de la sala</label><input id="new-room-name" className="text-field" value={roomName} onChange={(event) => setRoomName(event.target.value.slice(0, 32))} maxLength={32} placeholder="Sala ParaYA" /><button className="primary-button entry-submit" disabled={connectionBusy || !playerName.trim()} onClick={() => void createRoom()}>{connectionBusy ? "Creando sala…" : "Crear sala"}</button></> : <><label className="field-label entry-label" htmlFor="room-pin">PIN de la sala</label><input id="room-pin" className="text-field entry-pin" value={joinPin} onChange={(event) => setJoinPin(event.target.value.toUpperCase().replace(/[^A-F0-9]/g, "").slice(0, 6))} onKeyDown={(event) => event.key === "Enter" && void joinRoom()} maxLength={6} placeholder="Ej. A4F29C" autoComplete="off" /><button className="primary-button entry-submit" disabled={connectionBusy || !playerName.trim() || joinPin.length !== 6} onClick={() => void joinRoom()}>{connectionBusy ? "Buscando sala…" : "Entrar a la sala"}</button></>}
            {connectionError && <p className="connection-error" role="alert">{connectionError}{connectionError.includes("Anonymous") || connectionError.includes("anonymous") ? " Activa Anonymous Sign-Ins en Supabase → Authentication → Sign In / Providers." : ""}</p>}
          </section>
        </> : phase === "lobby" ? <>
          <div className="hero"><div className="hero-copy"><h1>Una letra.<br /><em>Mil recuerdos.</em></h1><p>Reúne a tus amigos y que gane quien tenga la respuesta más ingeniosa.</p></div><div className="hero-mascot"><Image src="/personaje-paraya.png" alt="Personaje de ParaYA, listo para jugar Stop" width={700} height={923} priority className="mascot-image" /></div></div>
          <div className="room-banner"><div className="room-copy"><span>ESTÁS EN LA SALA</span><strong>{roomName}</strong></div><div className="pin-block"><span>PIN DE LA SALA</span><strong>{roomPin}</strong></div><button className="share-button" onClick={openShareDialog}>Invitar</button></div>
          <section className="card players-card"><div className="section-head"><div><span className="step-label">01 — ANTES DE JUGAR</span><h2>La mesa está lista</h2></div><span className="count-pill">{players.length} jugadores</span></div><div className="player-list">{players.map((p, i) => <div className="player-row" key={p.id}><div className={`player-avatar avatar-${i % 5}`}>{p.name.slice(0, 1).toUpperCase()}</div>{p.id === playerId || isHost ? <input className="player-name-input" aria-label={`Nombre de ${p.name}`} value={p.id === playerId ? playerName : p.name} maxLength={24} onChange={(event) => { const value = event.target.value.slice(0, 24); if (p.id === playerId) setPlayerName(value); else setPlayers((all) => all.map((player) => player.id === p.id ? { ...player, name: value } : player)); }} onBlur={(event) => void renamePlayer(p.id, event.target.value)} /> : <strong>{p.name}</strong>}{p.isHost && <span className="host-pill">ANFITRIÓN</span>}<span className="ready-check">✓</span></div>)}</div><p className="room-invite-note">Comparte el PIN para que tus amigos se unan desde sus dispositivos.</p></section>
          {isHost ? <section className="card setup-card"><div className="section-head"><div><span className="step-label">02 — PREPARA LA PARTIDA</span><h2>Reglas a tu manera</h2></div></div>
            <label className="field-label" htmlFor="room-name">Nombre de la sala</label><input id="room-name" className="text-field" value={roomName} onChange={(e) => setRoomName(e.target.value.slice(0, 32))} maxLength={32} />
            <div className="setting-grid"><div><label className="field-label" htmlFor="round-count">Número de rondas</label><div className="stepper"><button aria-label="Menos rondas" onClick={() => setRoundCount((n) => Math.max(2, n - 1))}>−</button><strong id="round-count">{roundCount}</strong><button aria-label="Más rondas" onClick={() => setRoundCount((n) => Math.min(10, n + 1))}>＋</button></div><small>Entre 2 y 10 rondas</small></div><div className="mode-setting"><span className="field-label mode-label">Modo de juego</span><div className="mode-switch"><button className={mode === "manual" ? "selected" : ""} onClick={() => setMode("manual")}>Manual</button><button className={mode === "automatic" ? "selected" : ""} onClick={() => setMode("automatic")}>Con tiempo</button></div>{mode === "automatic" && <div className="duration-control"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 1.5M9 2h6M12 2v3M19 5l1.5 1.5" /></svg><input aria-label="Duración de la ronda en segundos" type="number" inputMode="numeric" min={30} max={300} step={1} value={durationDraft} onChange={(event) => setDurationDraft(event.target.value)} onBlur={() => { const parsed = Number(durationDraft); const nextDuration = durationDraft ? Math.max(30, Math.min(300, parsed)) : duration; setDuration(nextDuration); setDurationDraft(String(nextDuration)); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} /><span>segundos</span></div>}</div></div>
            <div className="subhead"><div><span className="field-label">Categorías</span><p>Elige las que quieras para esta partida.</p></div><span className="count-pill">{activeCategories.length} activas</span></div>
            <div className="category-grid">{[...DEFAULTS, ...SUGGESTIONS].map((c) => <button key={c.id} className={`category-chip ${selectedCategories.includes(c.id) ? "checked" : ""}`} onClick={() => toggleCategory(c.id)}><span>{selectedCategories.includes(c.id) ? "✓" : "+"}</span>{c.name}</button>)}{customCategories.map((c) => <button key={c.id} className={`category-chip ${selectedCategories.includes(c.id) ? "checked" : ""}`} onClick={() => toggleCategory(c.id)}><span>{selectedCategories.includes(c.id) ? "✓" : "+"}</span>{c.name}</button>)}</div>
            <div className="custom-row"><input className="text-field" value={customName} onChange={(e) => setCustomName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCustomCategory()} placeholder="Añadir categoría personalizada" maxLength={32} /><button className="outline-button" onClick={addCustomCategory}>＋ Añadir</button></div>
            <div className="subhead letters-head"><div><span className="field-label">Letras disponibles</span><p>También puedes jugar con la Ñ.</p></div><button className="text-button" onClick={() => setLetters(letters.length === ALPHABET.length ? [] : [...ALPHABET])}>{letters.length === ALPHABET.length ? "Ninguna" : "Todas"}</button></div>
            <div className="letter-grid">{ALPHABET.map((letter) => <button key={letter} className={letters.includes(letter) ? "letter selected" : "letter"} onClick={() => toggleLetter(letter)}>{letter}</button>)}</div>
          </section> : <section className="card guest-waiting"><span className="step-label">ESTÁS EN LA SALA</span><h2>Esperando al anfitrión</h2><p>El anfitrión elegirá las categorías y las letras. La partida aparecerá aquí cuando empiece.</p></section>}
          {isHost ? <div className="lobby-actions"><button className="cancel-room-button" onClick={() => void cancelRoom()} disabled={cancelBusy}>{cancelBusy ? "Cancelando…" : "Cancelar sala"}</button><button className="primary-button start-button" onClick={startGame}>Empezar partida</button></div> : <p className="privacy-note">Estás conectado. Espera a que el anfitrión inicie la partida.</p>}
        </> : <>
          {phase !== "podium" && phase !== "countdown" && <div className="game-heading"><div><span className="step-label">{phase === "playing" ? "EN JUEGO" : phase === "review" ? "REVISIÓN DE RESPUESTAS" : "RESULTADOS"} · RONDA {roundNumber} DE {roundCount}</span><h1>{phase === "playing" ? <>¡Piensa rápido,<br /><em>la letra es...</em></> : phase === "review" ? <>Revisemos<br /><em>las respuestas.</em></> : <>¡Buena partida,<br /><em>equipo!</em></>}</h1></div><div className="letter-card"><span>LETRA</span><strong>{currentRound?.letter}</strong></div></div>}
          {phase === "playing" && <section className="card game-card">
            <div className="play-toolbar">
              <div><span className="field-label">Respondiendo como</span><strong className="active-player-name">{players.find((player) => player.id === playerId)?.name}</strong></div>
              <div className="play-toolbar-actions">
                {isHost && <button className="end-game-button" onClick={endGame}>Terminar partida</button>}
                {mode === "automatic" && <div className="timer"><span>TIEMPO</span><strong>00:{String(seconds).padStart(2, "0")}</strong></div>}
              </div>
            </div>
            <p className="hint">Escribe una respuesta por categoría que empiece con <b>{currentRound?.letter}</b>.</p>
            <div className="answer-list">{activeCategories.map((cat, i) => <label className="answer-row" key={cat.id}><span className="answer-index">{String(i + 1).padStart(2, "0")}</span><span className="answer-name">{cat.name}</span><input disabled={stoppingRound} value={currentRound?.answers[playerId]?.[cat.id] ?? ""} onChange={(e) => updateAnswer(playerId, cat.id, e.target.value)} placeholder={`Una palabra con ${currentRound?.letter}...`} autoComplete="off" /></label>)}</div>
            <button className={`stop-button${activeCategories.some((category) => !(currentRound?.answers[playerId]?.[category.id] ?? "").trim()) ? " stop-button-pending" : ""}`} onClick={() => void stopRound()} disabled={stoppingRound} aria-disabled={activeCategories.some((category) => !(currentRound?.answers[playerId]?.[category.id] ?? "").trim())} title={activeCategories.some((category) => !(currentRound?.answers[playerId]?.[category.id] ?? "").trim()) ? "Completa todas las categorías para finalizar la ronda" : undefined}>{stoppingRound ? "Guardando respuestas…" : "✋ ¡STOP!"}</button><p className="stop-hint">Cuando termines todas tus respuestas, detén la ronda.</p>
          </section>}
          {phase === "review" && <section className="card review-card">
            <div className="review-top">
              <div><span className="step-label">VALIDACIÓN</span><h2>{isHost ? "Revisa cada respuesta" : "Respuestas de la ronda"}</h2></div>
              <div className="review-visual"><Image src="/personaje-paraya.png" alt="Personaje ParaYA acompañando la revisión" width={700} height={923} priority className="review-mascot" /><span className="host-pill">{isHost ? "SOLO ANFITRIÓN" : "EN REVISIÓN"}</span></div>
            </div>
            <p className="hint">{isHost ? "Puedes corregir cada respuesta escribiendo en su campo y luego aprobarla, vetarla o marcarla como duplicada." : "El anfitrión está revisando las respuestas. Los puntajes aparecerán cuando termine."}</p>
            {activeCategories.map((cat) => <div className="review-category" key={cat.id}>
              <h3>{cat.name}</h3>
              {players.map((p) => {
                const value = currentRound?.answers[p.id]?.[cat.id] ?? "";
                const decision = value.trim() ? currentRound?.decisions[`${p.id}:${cat.id}`] ?? "approved" : "vetoed";
                const status = decision === "duplicate" ? "Duplicada" : decision === "vetoed" ? "Vetada" : "Aprobada";
                return <div className={`review-answer ${decision}`} key={p.id}>
                  <div className="review-answer-content">{isHost ? <input className="review-answer-input" aria-label={`Editar respuesta de ${p.name} en ${cat.name}`} value={value} placeholder="Sin respuesta" maxLength={60} onChange={(event) => editReviewAnswer(p.id, cat.id, event.target.value)} onBlur={(event) => { const editedValue = event.target.value; trackReviewWrite(`answer:${p.id}:${cat.id}`, () => saveReviewAnswer(p.id, cat.id, editedValue)); }} /> : <strong>{value.trim() || "Sin respuesta"}</strong>}<small>{p.name} · {status}</small></div>
                  {isHost && value && <div className="decision-buttons"><button title="Aprobar" onClick={() => setDecision(p.id, cat.id, "approved")}>✓</button><button title="Marcar duplicada" onClick={() => setDecision(p.id, cat.id, "duplicate")}>≋</button><button title="Vetar" onClick={() => setDecision(p.id, cat.id, "vetoed")}>×</button></div>}
                </div>;
              })}
            </div>)}
            {isHost ? <button className="primary-button" onClick={() => void finishReview()}>Terminar revisión <span>→</span></button> : <p className="privacy-note review-waiting-note">Esperando a que el anfitrión termine la revisión.</p>}
          </section>}
          {phase === "results" && <section className="card results-card">
            <div className="results-heading">
              <div><span className="step-label">RONDA {roundNumber}</span><h2>Clasificación de la ronda</h2></div>
              <div className="results-mascot-wrap"><Image src="/personaje-paraya.png" alt="Personaje ParaYA celebrando los resultados" width={700} height={923} className="results-mascot" /></div>
            </div>
            {roundScores.map((p, i) => <div className="score-row" key={p.id}><span className="place-number">{i > 0 && p.score === roundScores[i - 1].score ? i : i + 1}</span><span className={`player-avatar avatar-${i % 5}`}>{p.name.slice(0, 1).toUpperCase()}</span><strong>{p.name}</strong><span className="score-value">{p.score} <small>pts</small></span></div>)}
            <span className="step-label total-label">ACUMULADO DE LA PARTIDA</span>
            {totals.map((p, i) => <div className="score-row" key={`total-${p.id}`}><span className="place-number">{i > 0 && p.score === totals[i - 1].score ? i : i + 1}</span><span className={`player-avatar avatar-${i % 5}`}>{p.name.slice(0, 1).toUpperCase()}</span><strong>{p.name}</strong><span className="score-value">{p.score} <small>pts</small></span></div>)}
            {roundNumber < roundCount && (isHost ? <div className="result-actions"><button className="primary-button" onClick={() => spinForRound("next")}>Siguiente ronda <span>→</span></button></div> : <p className="privacy-note">Esperando a que el anfitrión inicie la siguiente ronda.</p>)}
            {isHost && <button className="text-button" onClick={() => setPhase("review")}>Volver a revisar esta ronda</button>}
          </section>}
          {phase === "podium" && <section className="card podium-card">
            <div className="podium-confetti" aria-hidden="true">{Array.from({ length: 14 }, (_, index) => <span key={index} className={`podium-spark podium-spark-${index + 1}`} />)}</div>
            <span className="step-label">RESULTADO FINAL · {roundCount} RONDAS</span>
            <h1 className="podium-title">¡Estos son los<br /><em>ganadores!</em></h1>
            <div className="podium-mascot-wrap"><Image src="/personaje-paraya.png" alt="Personaje ParaYA celebrando a los ganadores" width={700} height={923} priority className="podium-mascot" /></div>
            <div className="podium-stage" aria-label="Podio de puntajes acumulados">
              {[1, 0, 2].map((rank) => {
                const winner = totals[rank];
                return <div className={`podium-place podium-place-${rank + 1}`} key={rank}>
                  <div className="podium-column">
                    <span className="podium-medal">{rank + 1}° Puesto</span>
                    {winner ? <><strong className="podium-winner-name">{winner.name || "Jugador"}</strong><span className="podium-score">{winner.score}<small> pts</small></span></> : <><strong className="podium-winner-name podium-empty">Sin jugador</strong><span className="podium-score">—</span></>}
                  </div>
                </div>;
              })}
            </div>
            {isHost ? <button className="primary-button podium-new-game" onClick={() => { setPhase("lobby"); setRounds([]); setRoundNumber(1); setSeconds(duration); }}>Nueva partida</button> : <p className="privacy-note">Esperando a que el anfitrión prepare otra partida.</p>}
          </section>}
        </>}
      </section>
      <aside className="side-column"><section className="side-card side-how"><span className="step-label">¿CÓMO SE JUEGA?</span><h3>Las reglas<br />son simples.</h3><div className="how-row"><span>1</span><p>Sale una letra al azar.</p></div><div className="how-row"><span>2</span><p>Completa cada categoría.</p></div><div className="how-row"><span>3</span><p>Di STOP y validen juntos.</p></div><div className="points-box"><strong>200</strong><div><b>puntos</b><small>Si eres el único que respondió.</small></div></div><div className="points-box"><strong>100</strong><div><b>puntos</b><small>Respuesta única entre varios.</small></div></div><div className="points-box"><strong>50</strong><div><b>puntos</b><small>Respuesta duplicada aprobada.</small></div></div></section><section className="side-card side-note"><div><strong>Un espacio seguro<br />para jugar bonito.</strong><p>Las respuestas se revisan entre todos y el anfitrión cuida que las reglas sean justas.</p><small className="room-capacity-note">Máximo 20 jugadores por sala.</small></div></section><div className="footer-links"><div className="footer-credit"><span>© ParaYA · Hecho para jugar juntos.</span><span>By: Ing. Jessica Sanmartin</span></div><nav className="footer-legal-links" aria-label="Enlaces informativos"><button type="button" onClick={() => setInfoDialog("help")}>Ayuda</button><button type="button" onClick={() => setInfoDialog("privacy")}>Privacidad</button></nav><div className="social-links" aria-label="Redes sociales"><a href="https://github.com/ing-jessicasanmartin" target="_blank" rel="noreferrer" aria-label="GitHub de Jessica Sanmartin" title="GitHub"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1C5.923 1 1 5.923 1 12c0 4.867 3.149 8.979 7.521 10.436.55.096.756-.233.756-.522 0-.262-.013-.95-.013-1.868-2.75.509-3.465-.674-3.685-1.292-.124-.317-.66-1.293-1.128-1.554-.385-.207-.935-.715-.014-.729.866-.014 1.485.797 1.692 1.128.99 1.663 2.571 1.196 3.204.908.096-.715.385-1.196.701-1.512-2.46-.275-5.032-1.237-5.032-5.472 0-1.21.426-2.213 1.128-2.997-.11-.275-.495-1.43.11-2.97 0 0 .921-.288 3.025 1.142a10.193 10.193 0 0 1 5.5 0c2.104-1.444 3.025-1.142 3.025-1.142.605 1.54.22 2.695.11 2.97.702.784 1.128 1.773 1.128 2.997 0 4.248-2.585 5.197-5.046 5.472.399.344.743 1.004.743 2.034 0 1.471-.014 2.654-.014 3.025 0 .289.206.632.756.522C19.851 20.979 23 16.854 23 12c0-6.077-4.923-11-11-11Z" /></svg></a><a href="https://www.linkedin.com/in/ing-jessicasanmartin" target="_blank" rel="noreferrer" aria-label="LinkedIn de Jessica Sanmartin" title="LinkedIn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.45 2H3.55C2.69 2 2 2.68 2 3.52v16.96c0 .84.69 1.52 1.55 1.52h16.9c.86 0 1.55-.68 1.55-1.52V3.52c0-.84-.69-1.52-1.55-1.52ZM7.93 18.7H4.98V9.2h2.95v9.5ZM6.45 7.9a1.71 1.71 0 1 1 0-3.42 1.71 1.71 0 0 1 0 3.42Zm12.27 10.8h-2.94v-4.62c0-1.1-.02-2.51-1.53-2.51-1.53 0-1.77 1.19-1.77 2.43v4.7H9.54V9.2h2.82v1.3h.04c.39-.74 1.35-1.52 2.78-1.52 2.97 0 3.54 1.95 3.54 4.49v5.23Z" /></svg></a><a href="https://www.tiktok.com/@ing.jessicasanmartin" target="_blank" rel="noreferrer" aria-label="TikTok de Jessica Sanmartin" title="TikTok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.6 6.3a5.7 5.7 0 0 1-3.5-4.9V1h-4.2v15.1a3.3 3.3 0 1 1-2.4-3.17V8.6a7.5 7.5 0 1 0 6.6 7.45V8.4a9.8 9.8 0 0 0 5.7 1.82V6.05c-.77 0-1.5-.08-2.2-.25Z" /></svg></a></div></div></aside>
    </div>
    {phase === "countdown" && <div className="countdown-overlay" role="timer" aria-live="off" aria-label={`La partida comienza en ${countdownSeconds}`}>
      <div className="countdown-panel"><Image src="/personaje-paraya.png" alt="Personaje ParaYA listo para iniciar la partida" width={700} height={923} className="countdown-mascot" /><span className="spin-kicker">LA PARTIDA COMIENZA EN</span><strong className="countdown-number" key={countdownSeconds}>{countdownSeconds}</strong><span className="countdown-caption">¡Prepárense para el sorteo de letra!</span></div>
    </div>}
    {phase === "spinning" && <div className="spin-overlay" role="dialog" aria-modal="true" aria-labelledby="spin-title">
      <div className="spin-panel">
        <span className="spin-kicker">SORTEO DE LETRA</span>
        <h2 id="spin-title">¡Prepárate!</h2>
        <p>La siguiente letra está por salir.</p>
        <div className={`spin-stage${spinSettled ? " spin-stage-settled" : ""}`} aria-hidden="true">
          {Array.from({ length: 8 }, (_, index) => <span key={index} className={`spin-star spin-star-${index + 1}`} />)}
          <div className={`spin-window${spinSettled ? " spin-window-settled" : ""}`}>
            <div className="spin-track" style={{ transform: spinInMotion ? `translateY(-${(spinningLetters.length - 1) * 110}px)` : "translateY(0)" }}>
              {spinningLetters.map((letter, index) => <div className={`spin-letter${index === spinningLetters.length - 1 ? " spin-letter-final" : ""}`} key={`${letter}-${index}`}>{letter}</div>)}
            </div>
          </div>
          <Image src="/personaje-paraya.png" alt="" width={700} height={923} className="spin-mascot" />
        </div>
      </div>
    </div>}
    {phase === "stop-reveal" && <div className="stop-reveal-overlay" role="dialog" aria-modal="true" aria-labelledby="stop-reveal-title">
      <div className="stop-reveal-content">
        <Image src="/personaje-paraya.png" alt="Personaje ParaYA anunciando el cierre de la ronda" width={700} height={923} priority className="stop-reveal-mascot" />
        <h2 id="stop-reveal-title">¡STOP!</h2>
        <p>Las respuestas quedaron bloqueadas.</p>
      </div>
    </div>}
    {shareDialogOpen && activeRoom && <div className="share-dialog-overlay" role="dialog" aria-modal="true" aria-labelledby="share-dialog-title" onClick={() => setShareDialogOpen(false)}>
      <section className="share-dialog" onClick={(event) => event.stopPropagation()}>
        <button className="share-dialog-close" aria-label="Cerrar ventana de invitación" onClick={() => setShareDialogOpen(false)}>×</button>
        <Image src="/personaje-paraya.png" alt="Personaje ParaYA invitando a jugar" width={700} height={923} className="share-dialog-mascot" />
        <span className="step-label">INVITA A TUS AMIGOS</span>
        <h2 id="share-dialog-title">Sala {activeRoom.pin}</h2>
        <div className="share-qr-frame"><QRCodeSVG value={shareLink} size={208} level="M" includeMargin bgColor="#ffffff" fgColor="#38204f" /></div>
        <p className="share-dialog-prompt">Escanea el código o comparte este enlace:</p>
        <div className="share-link-box" title={shareLink}>{shareLink}</div>
        <div className="share-dialog-actions"><button className="share-action-button share-action-primary" onClick={() => void shareInviteLink()}><span aria-hidden="true">↗</span> Compartir</button><button className="share-action-button" onClick={() => void copyInviteLink()}>{inviteCopied ? "¡Enlace copiado!" : "Copiar enlace"}</button></div>
        <p className="share-dialog-pin">PIN de la sala: <strong>{activeRoom.pin}</strong></p>
      </section>
    </div>}
    {infoDialog && <div className="info-dialog-overlay" role="presentation" onClick={(event) => { if (event.target === event.currentTarget) setInfoDialog(null); }} onKeyDown={(event) => { if (event.key === "Escape") setInfoDialog(null); }}>
      <section className="info-dialog" role="dialog" aria-modal="true" aria-labelledby="info-dialog-title">
        <div className="info-dialog-heading"><Image src="/personaje-paraya.png" alt="Personaje de ParaYA" width={700} height={923} className="info-dialog-mascot" /><div><span className="step-label">{infoDialog === "help" ? "GUÍA DEL JUEGO" : "TUS DATOS"}</span><h2 id="info-dialog-title">{infoDialog === "help" ? "Cómo funciona una partida" : "Privacidad"}</h2></div></div>
        {infoDialog === "help" ? <div className="info-dialog-body"><ol className="help-steps"><li>El anfitrión crea la sala y configura las rondas, las categorías, las letras y el modo de juego.</li><li>Los participantes se unen con el PIN o el enlace compartido. También pueden incorporarse mientras la partida está en curso; empiezan con cero puntos en las rondas anteriores.</li><li>Antes de cada ronda aparece una cuenta regresiva y luego se sortea una letra para todos.</li><li>Cada participante completa las categorías con palabras que empiezan con esa letra. En el modo con tiempo hay un cronómetro.</li><li>Al decir <strong>STOP</strong>, se bloquean las respuestas y el grupo las revisa. El anfitrión puede editar una respuesta y el equipo decide si se aprueba, se marca como duplicada o se veta.</li><li>Se muestran los puntos de la ronda y el acumulado. Al terminar todas las rondas aparece el podio final.</li></ol><div className="help-scoring"><strong>¿Cómo se puntúa?</strong><p>Las respuestas válidas suman 200 puntos si nadie más respondió esa categoría, 100 si la respuesta válida es distinta a la de los demás y 50 si la respuesta duplicada se aprueba.</p></div></div> : <div className="info-dialog-body privacy-copy"><p><strong>Datos que utiliza el juego:</strong> El nombre que eliges como alias y un identificador anónimo de jugador, el PIN y la actividad de la sala, tus respuestas y tus puntuaciones. ParaYA no solicita información confidencial de los jugadores.</p><p><strong>Para qué se utilizan:</strong> Crear y administrar salas, sincronizar la partida, mostrar respuestas y resultados a las personas de la misma sala y mantener el funcionamiento seguro del servicio. ParaYA no utiliza estos datos para enviar publicidad.</p><p><strong>Quién presta el servicio:</strong> ParaYA utiliza Supabase para la autenticación, la base de datos y la sincronización de las partidas, y Vercel para alojar la aplicación. Las personas que comparten una sala pueden ver los nombres, respuestas y puntuaciones que forman parte de la partida.</p><p><strong>Conservación:</strong> Los datos se conservan mientras existan los registros de la sala.</p><p><strong>Tus derechos:</strong> Puedes retirarte del juego cuando quieras.</p></div>}
        <div className="info-dialog-actions"><button className="primary-button" autoFocus onClick={() => setInfoDialog(null)}>Cerrar</button></div>
      </section>
    </div>}
    {stopIncompleteNotice && <div className="invite-notice-overlay" role="alertdialog" aria-modal="true" aria-labelledby="stop-incomplete-title" onClick={(event) => { if (event.target === event.currentTarget) setStopIncompleteNotice(false); }}>
      <section className="invite-notice-card stop-incomplete-card">
        <Image src="/personaje-paraya.png" alt="Personaje ParaYA recordándote completar las categorías" width={700} height={923} className="invite-notice-mascot" />
        <div className="invite-notice-copy"><span className="step-label">RONDA EN CURSO</span><h2 id="stop-incomplete-title">Aún faltan respuestas</h2><p>Para hacer ✋ ¡STOP! y finalizar la ronda, debes completar todas las categorías.</p><button className="primary-button" autoFocus onClick={() => setStopIncompleteNotice(false)}>Entendido</button></div>
      </section>
    </div>}
    {invitePromptOpen && <div className="invite-notice-overlay" role="dialog" aria-modal="true" aria-labelledby="invite-notice-title" onClick={() => setInvitePromptOpen(false)}>
      <section className="invite-notice-card" onClick={(event) => event.stopPropagation()}>
        <Image src="/personaje-paraya.png" alt="Personaje ParaYA" width={700} height={923} className="invite-notice-mascot" />
        <div className="invite-notice-copy"><span className="step-label">¡CASI LISTOS!</span><h2 id="invite-notice-title">Falta alguien en la sala</h2><p>Invita al menos a otra persona para comenzar la partida.</p><button className="primary-button" autoFocus onClick={() => setInvitePromptOpen(false)}>Entendido</button></div>
      </section>
    </div>}
    {phase === "lobby" && activeRoom && !isHost && !guestWaitingDismissed && <div className="invite-notice-overlay guest-waiting-overlay" role="dialog" aria-modal="true" aria-labelledby="guest-waiting-title">
      <section className="invite-notice-card" aria-live="polite">
        <Image src="/personaje-paraya.png" alt="Personaje ParaYA" width={700} height={923} className="invite-notice-mascot" />
        <div className="invite-notice-copy"><span className="step-label">SALA {activeRoom.pin}</span><h2 id="guest-waiting-title">¡Ya estás en la sala!</h2><p>Esperando que el anfitrión inicie la partida.</p><button className="primary-button" autoFocus onClick={() => setGuestWaitingDismissed(true)}>Entendido</button></div>
      </section>
    </div>}
    {roomCancelledNotice && <div className="invite-notice-overlay" role="alertdialog" aria-modal="true" aria-labelledby="room-cancelled-title">
      <section className="invite-notice-card">
        <Image src="/personaje-paraya.png" alt="Personaje ParaYA" width={700} height={923} className="invite-notice-mascot" />
        <div className="invite-notice-copy"><span className="step-label">SALA CANCELADA</span><h2 id="room-cancelled-title">El anfitrión canceló la sala</h2><p>La partida se cerró. En unos segundos volverás al inicio.</p><button className="primary-button" autoFocus onClick={() => void returnHomeAfterCancellation()}>Ir al inicio</button></div>
      </section>
    </div>}
    {toast && <div role="status" className="toast">{toast}</div>}
  </main>;
}
