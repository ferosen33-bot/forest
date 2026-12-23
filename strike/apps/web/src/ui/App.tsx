import { useCallback, useEffect, useState } from "react";
import { watchRefresh } from "../game/refreshRate";
import { GAME } from "@strike/shared";
import type { GameConnection } from "../net/connection";
import { online } from "../net/connection";
import { audio } from "../game/audio/audio";
import { account, useAccount } from "./account";
import { Button } from "./common";
import { GameView } from "./GameView";
import { AccountBox } from "./screens/AccountBox";
import { CreditsScreen } from "./screens/CreditsScreen";
import { ExitScreen } from "./screens/ExitScreen";
import { LeaderboardScreen } from "./screens/LeaderboardScreen";
import { LoadoutScreen } from "./screens/LoadoutScreen";
import { PlayScreen } from "./screens/PlayScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { RankedScreen } from "./screens/RankedScreen";
import { ServerBrowser } from "./screens/ServerBrowser";
import { SettingsScreen } from "./screens/SettingsScreen";
import { StatsScreen } from "./screens/StatsScreen";
import { UnrankedScreen } from "./screens/UnrankedScreen";
import { MenuBackground } from "./MenuBackground";
import { MenuStage } from "./MenuStage";
import { BrandMark, Wordmark } from "./brand";
import { FriendsScreen } from "./screens/FriendsScreen";
import { AdminScreen } from "./screens/AdminScreen";
import { roomPossible } from "../net/roomLink";
import { OFFLINE_ONLY } from "../offline";

export type Screen =
  | "menu"
  | "play"
  | "friends"
  | "ranked"
  | "unranked"
  | "zombie"
  | "loadout"
  | "profile"
  | "leaderboard"
  | "stats"
  | "settings"
  | "servers"
  | "credits"
  | "admin"
  | "exit";

export interface Nav {
  go(s: Screen): void;
  start(conn: GameConnection): void;
  error(msg: string): void;
}

export function App() {
  // Prüf-Oberfläche für Betreiber: nur über die Adresse …/#admin erreichbar (nicht im Spielermenü)
  const [screen, setScreen] = useState<Screen>(() => (location.hash === "#admin" ? "admin" : "menu"));
  const [conn, setConn] = useState<GameConnection | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const acc = useAccount();

  useEffect(() => {
    void account.refresh();
    // Ohne Verbindung öfter nachsehen: Nach einem kurzen Aussetzer soll das Menü nicht 30 s lang gesperrt bleiben
    let n = 0;
    const t = setInterval(() => {
      if (++n % 6 === 0 || account.get().server === "offline") void account.refresh();
    }, 5000);
    return () => clearInterval(t);
  }, []);

  // Menümusik: Browser erlauben Ton erst nach der ersten Eingabe
  const inGame = conn !== null;
  useEffect(() => {
    audio.setMenuMusic(!inGame);
    if (inGame) return;
    const stopWatch = watchRefresh();
    const wake = () => audio.ensure();
    window.addEventListener("pointerdown", wake, { once: true });
    window.addEventListener("keydown", wake, { once: true });
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      stopWatch();
    };
  }, [inGame]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const nav: Nav = {
    go: setScreen,
    start: (c) => setConn(c),
    error: (m) => setToast(m),
  };

  const onLeave = useCallback(() => {
    setConn(null);
    void account.refresh();
  }, []);

  if (conn) return <GameView conn={conn} onLeave={onLeave} />;

  const rejoin = async () => {
    const am = acc.me?.activeMatch;
    if (!am) return;
    try {
      nav.start(await online.joinById(am.roomId));
    } catch (e) {
      nav.error(`Wiederbeitritt fehlgeschlagen: ${(e as Error).message}`);
      void account.refresh();
    }
  };

  return (
    <div className="menu-root">
      <MenuBackground home={screen === "menu"} />
      <header className="topbar">
        <div className="logo" onClick={() => setScreen("menu")}>
          <BrandMark size={34} />
          <Wordmark />
          <small>v{GAME.version}</small>
        </div>
        <div
          className={`server-state ${acc.server}`}
          title={acc.store ? `Speicher: ${acc.store}` : ""}
        >
          {OFFLINE_ONLY
            ? "Offline-Testversion – ohne Gameserver"
            : acc.server === "online"
              ? "Server online"
              : acc.server === "offline"
                ? "Server nicht erreichbar – Offline-Modi verfügbar"
                : "Prüfe Server …"}
        </div>
        {!OFFLINE_ONLY && <AccountBox nav={nav} />}
      </header>
      {acc.me?.activeMatch && (
        <div className="banner">
          Du hast ein laufendes {acc.me.activeMatch.ranked ? "Ranked-" : ""}
          Match.
          <Button kind="primary" onClick={rejoin}>
            Wieder beitreten
          </Button>
        </div>
      )}
      <main className="menu-main">
        {screen === "menu" && <MainMenu nav={nav} />}
        {screen === "play" && <PlayScreen nav={nav} />}
        {screen === "friends" && <FriendsScreen nav={nav} />}
        {screen === "ranked" && <RankedScreen nav={nav} />}
        {screen === "unranked" && <UnrankedScreen nav={nav} />}
        {screen === "zombie" && <ServerBrowser nav={nav} mode="zombie" />}
        {screen === "servers" && <ServerBrowser nav={nav} mode="all" />}
        {screen === "loadout" && <LoadoutScreen nav={nav} />}
        {screen === "profile" && <ProfileScreen nav={nav} />}
        {screen === "leaderboard" && <LeaderboardScreen nav={nav} />}
        {screen === "stats" && <StatsScreen nav={nav} />}
        {screen === "settings" && (
          <SettingsScreen onBack={() => setScreen("menu")} />
        )}
        {screen === "credits" && <CreditsScreen nav={nav} />}
        {screen === "exit" && <ExitScreen nav={nav} />}
        {screen === "admin" && <AdminScreen nav={nav} />}
      </main>
      {toast && (
        <div className="toast" role="alert" onClick={() => setToast(null)}>
          {toast}
        </div>
      )}
    </div>
  );
}

/** Menüpunkte, die einen Gameserver brauchen (im Offline-Build ausgeblendet). */
const ONLINE_SCREENS = new Set<Screen>([
  "ranked",
  "unranked",
  "zombie",
  "profile",
  "leaderboard",
  "stats",
  "servers",
]);

function MainMenu({ nav }: { nav: Nav }) {
  const all: { id: Screen; label: string; sub: string }[] = [
    {
      id: "play",
      label: "Spielen",
      sub: OFFLINE_ONLY
        ? "Training, Bots, Zombie Escape"
        : "Training, Offline gegen Bots, Online",
    },
    {
      id: "friends",
      label: "Mit Freunden",
      sub: "Gemeinsam in diesem Artefakt spielen",
    },
    { id: "ranked", label: "Ranked", sub: "5v5 · Matchmaking mit Wertung" },
    { id: "unranked", label: "Unranked", sub: "5v5 · lockeres Matchmaking" },
    { id: "zombie", label: "Zombie Escape", sub: "Koop gegen die Horde" },
    { id: "loadout", label: "Loadouts", sub: "Schnellkauf je Team" },
    { id: "profile", label: "Profil", sub: "Konto, Rang, Verlauf" },
    { id: "leaderboard", label: "Rangliste", sub: "Aktuelle Saison" },
    { id: "stats", label: "Statistiken", sub: "Deine Leistungswerte" },
    { id: "settings", label: "Einstellungen", sub: "Steuerung, Grafik, Audio" },
    { id: "servers", label: "Serverliste", sub: "Laufende Server" },
    { id: "credits", label: "Credits", sub: "Lizenzen & Autoren der Assets" },
    { id: "exit", label: "Beenden", sub: "" },
  ];
  // „Mit Freunden“ im Artefakt-Build immer (die Seite erklärt, falls kein Kanal kommt), sonst nur mit Live-Kanal
  const items = all.filter(
    (i) =>
      (!OFFLINE_ONLY || !ONLINE_SCREENS.has(i.id)) &&
      (i.id !== "friends" || OFFLINE_ONLY || roomPossible()),
  );
  return (
    <div className="menu-home">
      <nav className="main-menu" data-testid="main-menu">
        {items.map((i) => (
          <Button
            key={i.id}
            kind={i.id === "play" ? "primary" : undefined}
            onClick={() => nav.go(i.id)}
            testId={`menu-${i.id}`}
          >
            <span className="mm-label">{i.label}</span>
            {i.sub && <span className="mm-sub">{i.sub}</span>}
          </Button>
        ))}
        {OFFLINE_ONLY && (
          <p className="hint">
            Offline-Testversion: Ranked, Unranked, Serverliste, Konten und
            Ranglisten brauchen den Gameserver und sind hier ausgeblendet.
          </p>
        )}
      </nav>
      <section className="hero" aria-label="Spielvorstellung">
        <div className="hero-mark">
          <Wordmark big />
          <div className="hero-line" />
          <div className="hero-tag">Taktischer 5v5-Shooter · nahe Zukunft</div>
        </div>
        <MenuStage />
      </section>
    </div>
  );
}
