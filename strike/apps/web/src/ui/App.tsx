import { useCallback, useEffect, useRef, useState } from "react";
import { watchRefresh } from "../game/refreshRate";
import { WORLD, GAME, type HubPanelId, type HubStation } from "@strike/shared";
import type { GameConnection } from "../net/connection";
import { LocalConnection, online } from "../net/connection";
import { settings, useSettings } from "../settings";
import { audio } from "../game/audio/audio";
import { account, useAccount } from "./account";
import { Button, fmtTime } from "./common";
import { GameView } from "./GameView";
import { DrillScreen, GateScreen, type Drill } from "./hub/GateScreen";
import { ShiftScreen } from "./hub/ShiftScreen";
import { HubView } from "./hub/HubView";
import { DeviceCareer, InfoScreen } from "./hub/InfoScreen";
import { TitleScreen } from "./hub/TitleScreen";
import { AccountBox } from "./screens/AccountBox";
import { CreditsScreen } from "./screens/CreditsScreen";
import { ExitScreen } from "./screens/ExitScreen";
import { ArmoryScreen } from "./vault/Armory";
import { AtelierScreen } from "./vault/Atelier";
import { DepotScreen } from "./vault/Depot";
import { LeaderboardScreen } from "./screens/LeaderboardScreen";
import { PlayScreen } from "./screens/PlayScreen";
import { ProfileScreen } from "./screens/ProfileScreen";
import { RankedScreen } from "./screens/RankedScreen";
import { ServerBrowser } from "./screens/ServerBrowser";
import { SettingsScreen } from "./screens/SettingsScreen";
import { ReplaysScreen } from "./screens/ReplaysScreen";
import { StatsScreen } from "./screens/StatsScreen";
import { UnrankedScreen } from "./screens/UnrankedScreen";
import { MenuBackground } from "./MenuBackground";
import { MenuStage } from "./MenuStage";
import { BrandMark, Wordmark } from "./brand";
import { FriendsScreen } from "./screens/FriendsScreen";
import { AdminScreen } from "./screens/AdminScreen";
import { LEGAL_TITLE, LegalLinks, LegalScreen, type LegalPage } from "./screens/LegalScreen";
import { StartNotice } from "./StartNotice";
import { MyCard } from "./PlayerCard";
import { DossierScreen } from "./screens/DossierScreen";
import { SpeechBar } from "./Speech";
import { desktop } from "../desktop";
import { useSteam } from "../steamStatus";
import { RecoveryDialog } from "./RecoveryDialog";
import { errorPlace } from "../errors";
import { noticeSeen } from "../legal";
import { GroupBox, GroupScreen } from "./GroupBox";
import { group } from "../net/group";
import { ranked } from "../net/ranked";
import { friendsHere } from "./CrewPlay";
import { Invites } from "./Friends";
import { social } from "../net/social";
import { OFFLINE_ONLY } from "../offline";

export type Screen =
  | "menu"
  | "play"
  | "friends"
  | "group"
  | "ranked"
  | "unranked"
  | "zombie"
  | "loadout"
  | "cases"
  | "outfit"
  | "file"
  | "profile"
  | "leaderboard"
  | "stats"
  | "replays"
  | "settings"
  | "servers"
  | "credits"
  | "admin"
  | LegalPage
  // nur auf der Basis: Tore, Übungen, Auskunft
  | "gate"
  | "zegate"
  | "shift"
  | Drill
  | "info"
  | "exit";

const DRILL = new Set<Screen>(["training", "tutorial", "nades"]);
const isDrill = (s: Screen): s is Drill => DRILL.has(s);
/** Was eine Station öffnet; ohne Server führen auch Rangliste und Profil zu den Werten dieses Geräts */
const PANEL: Record<HubPanelId, Screen> = {
  ranked: "ranked",
  unranked: "gate",
  zombie: "zegate",
  shift: "shift",
  training: "training",
  tutorial: "tutorial",
  nades: "nades",
  weapons: "loadout",
  cases: "cases",
  outfit: "outfit",
  leaderboard: "leaderboard",
  profile: "file",
  stats: "stats",
  replays: "replays",
  friends: "friends",
  info: "info",
};

/** Bildschirme mit eigener 3D-Bühne über dem ganzen Bild: Die Basis dahinter steht so lange still */
const VAULTS = new Set<Screen>(["loadout", "cases", "outfit"]);
const isLegal = (s: Screen): s is LegalPage => s in LEGAL_TITLE;

export interface Nav {
  go(s: Screen): void;
  start(conn: GameConnection): void;
  error(msg: string): void;
  info(msg: string): void;
}

export function App() {
  // Der Hinweis zu Alter und Lichtblitzen kommt vor allem anderen; die Prüf-Oberfläche der Betreiber braucht ihn nicht
  const [ok, setOk] = useState(() => noticeSeen() || location.hash === "#admin");
  return ok ? <Shell /> : <StartNotice onOk={() => setOk(true)} />;
}

function Shell() {
  // Prüf-Oberfläche für Betreiber: nur über die Adresse …/#admin erreichbar (nicht im Spielermenü)
  const [screen, setScreen] = useState<Screen>(() => (location.hash === "#admin" ? "admin" : "menu"));
  const [conn, setConn] = useState<GameConnection | null>(null);
  const [toast, setToast] = useState<{ text: string; info?: boolean } | null>(
    null,
  );
  const acc = useAccount();
  const simple = useSettings().home === "menu";
  /** Verbindung zur Basis; sie endet, sobald ein Match beginnt */
  const [hub, setHub] = useState<GameConnection | null>(null);
  const [station, setStation] = useState<HubStation | null>(null);
  const [entering, setEntering] = useState(false);
  const at = useRef({ hub: null as GameConnection | null, visited: false, busy: false, last: undefined as string | undefined });
  const serverOn = acc.server === "online";

  useEffect(() => {
    void account.refresh();
    // Ohne Verbindung öfter nachsehen: Nach einem kurzen Aussetzer soll das Menü nicht 30 s lang gesperrt bleiben
    let n = 0;
    const t = setInterval(() => {
      if (++n % 6 === 0 || account.get().server === "offline") void account.refresh();
    }, 5000);
    return () => clearInterval(t);
  }, []);

  // Browser erlauben Ton erst nach der ersten Eingabe
  const inGame = conn !== null || hub !== null;
  useEffect(() => {
    // Die Insel stellt ihr Radio selbst ein, sobald sie steht (Game.ts); bis dahin läuft die Titelmusik weiter
    if (conn) audio.music.go('off');
    else if (!hub) audio.music.go('title');
  }, [conn, hub]);
  useEffect(() => {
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

  const leaveHub = () => {
    void at.current.hub?.leave();
    at.current.hub = null;
    setHub(null);
    setStation(null);
  };
  const enterMatch = (c: GameConnection) => {
    leaveHub();
    // Im einfachen Menü geht es nach dem Match dort weiter, wo man war (z. B. Ranked mit Sperre); sonst auf die Insel
    if (settings.get().home === "hub") setScreen("menu");
    setConn(c);
  };
  const enterHub = async () => {
    if (at.current.busy || at.current.hub) return;
    at.current.busy = true;
    setEntering(true);
    const me = account.get().me;
    const alone = () => new LocalConnection({ mode: "hub", mapId: "hub", playerName: me?.user.name ?? (settings.get().playerName || "Spieler"), bots: 0, botSkill: 0 });
    let c: GameConnection;
    try {
      c = me && account.get().server === "online" ? await online.hub() : alone();
    } catch (e) {
      console.warn("Basis nicht erreichbar", e);
      c = alone();
      nav.info("Die gemeinsame Insel ist gerade nicht erreichbar. Du bist allein hier, alles andere geht wie gewohnt.");
    }
    Object.assign(at.current, { hub: c, visited: true, busy: false });
    setEntering(false);
    setHub(c);
  };
  const openStation = (s: HubStation) => {
    at.current.last = s.id === "curfew" ? s.map : s.id;
    setStation(s);
    setScreen(s.id === "friends" && !friendsHere() ? "group" : s.id === "ranked" && (OFFLINE_ONLY || account.get().server !== "online") ? "gate" : PANEL[s.panel]);
  };

  const nav: Nav = {
    go: (s) => {
      setScreen(s);
      if (s === "menu") setStation(null);
    },
    start: (c) => {
      void ranked.stop(); // wer etwas anderes spielt, sucht nicht weiter
      enterMatch(c);
    },
    error: (text) => setToast({ text }),
    info: (text) => setToast({ text, info: true }),
  };

  useEffect(() => void (errorPlace.screen = screen), [screen]);

  // Gruppe und Ranked-Suche laufen unabhängig vom gerade offenen Bildschirm
  const search = ranked.use().q;
  useSteam(conn ? "" : search.s !== "idle" ? "Sucht ein Ranked-Match" : hub ? "Auf der Insel" : "Im Hauptmenü");
  const party = group.use();
  useEffect(() => {
    if (OFFLINE_ONLY) return;
    group.onMatch = nav.start;
    group.onSearch = (ticket) => {
      setScreen("ranked");
      // Kommt einer nicht in die Warteschlange, sucht auch der Rest nicht weiter
      ranked.start(ticket).catch(() => group.stopSearch());
    };
    social.onNews = nav.info;
    social.onInvite = () => audio.uiClick("ready");
    ranked.onMatch = enterMatch;
    ranked.onReady = () => {
      audio.uiClick("ready");
      setScreen("ranked");
    };
    ranked.onPenalty = () => void account.refresh();
    group.boot();
    desktop?.onJoin((code) => group.invited(code));
  }, []);
  useEffect(() => {
    if (acc.me && party.invite) void group.redeem();
  }, [acc.me, party.invite]);
  useEffect(() => {
    if (acc.me !== null) return;
    void group.leave(); // abgemeldet
    if (at.current.hub?.kind === "online") leaveHub();
  }, [acc.me]);
  useEffect(() => {
    const solo = !!conn && conn.kind !== "online";
    group.setPlaying(solo);
    social.setPlaying(solo);
  }, [conn]);
  const member = acc.me?.user.guest === false;
  useEffect(() => {
    if (!OFFLINE_ONLY) social.attach(member);
  }, [member]);
  useEffect(() => {
    if (party.note) setToast({ text: party.note, info: true });
  }, [party.note]);

  // Jeder Bildschirm beginnt oben
  const body = useRef<HTMLElement>(null);
  useEffect(() => {
    body.current?.scrollTo(0, 0); // gibt in neuen Browsern ein Promise zurück, das kein Aufräumer sein darf
  }, [screen]);

  /** Gleich noch ein Match, ohne Umweg über Menü oder Insel; eigener Schlüssel, damit nichts vom letzten Spiel bleibt */
  const [run, setRun] = useState(0);
  const [direct, setDirect] = useState(false);
  const onAgain = useCallback((c: GameConnection) => {
    setDirect(true);
    setRun((n) => n + 1);
    setConn(c);
  }, []);
  const onLeave = useCallback((to?: Screen) => {
    setConn(null);
    setDirect(false);
    if (to) setScreen(to);
    void account.refresh();
    // Nach dem Match geht es zurück auf die Insel
    if (at.current.visited && settings.get().home === "hub") void enterHub();
    // enterHub greift nur auf Refs und Setter zu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (conn)
    return (
      <>
        <GameView key={run} conn={conn} onLeave={onLeave} onAgain={onAgain} direct={direct} />
        <Invites at="match" />
        <SpeechBar />
      </>
    );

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

  const banners = (
    <>
      {acc.me?.activeMatch && (
        <div className="banner">
          Du hast ein laufendes {acc.me.activeMatch.ranked ? "Ranked-" : ""}
          Match.
          <Button kind="primary" onClick={rejoin}>
            Wieder beitreten
          </Button>
        </div>
      )}
      {party.invite && acc.me === null && (
        <div className="banner" data-testid="group-invite">
          Du wurdest in die Gruppe {party.invite} eingeladen. Melde dich{" "}
          {simple ? "oben rechts " : ""}an (ein Gastname genügt), dann bist du dabei.
        </div>
      )}
      {search.s !== "idle" && screen !== "ranked" && (
        <div className="banner">
          {search.s === "queued"
            ? `Ranked-Suche läuft … ${fmtTime(search.waited)}`
            : "Ranked-Suche läuft …"}
          <Button onClick={() => setScreen("ranked")}>Ansehen</Button>
          <Button kind="danger" onClick={() => void ranked.stop()}>
            Abbrechen
          </Button>
        </div>
      )}
    </>
  );
  const back = () => nav.go("menu");
  const page = (
    <>
      {screen === "play" && <PlayScreen nav={nav} />}
      {screen === "friends" && <FriendsScreen nav={nav} />}
      {screen === "group" && <GroupScreen nav={nav} />}
      {screen === "ranked" && <RankedScreen nav={nav} />}
      {screen === "unranked" && <UnrankedScreen nav={nav} />}
      {screen === "zombie" && <ServerBrowser nav={nav} mode="zombie" />}
      {screen === "servers" && <ServerBrowser nav={nav} mode="all" />}
      {(screen === "gate" || screen === "zegate") && <GateScreen key={screen} nav={nav} station={station} zombie={screen === "zegate"} />}
      {screen === "shift" && <ShiftScreen nav={nav} />}
      {isDrill(screen) && <DrillScreen key={screen} nav={nav} drill={screen} />}
      {screen === "loadout" && <ArmoryScreen nav={nav} />}
      {screen === "cases" && <DepotScreen nav={nav} />}
      {screen === "outfit" && <AtelierScreen nav={nav} onSide={(t) => hub?.team(t)} />}
      {screen === "file" && <DossierScreen nav={nav} />}
      {screen === "profile" && (serverOn ? <ProfileScreen nav={nav} /> : <DeviceCareer nav={nav} title="Profile" />)}
      {screen === "leaderboard" && (serverOn ? <LeaderboardScreen nav={nav} /> : <DeviceCareer nav={nav} title="Leaderboard" />)}
      {screen === "stats" && (serverOn ? <StatsScreen nav={nav} /> : <DeviceCareer nav={nav} title="Stats" />)}
      {screen === "replays" && <ReplaysScreen nav={nav} />}
      {screen === "info" && (
        <InfoScreen
          nav={nav}
          onTravel={(s) => {
            // CURFEW hat keinen eigenen Ort auf der Insel: gleich öffnen
            if (s.id === "curfew") return openStation(s as HubStation);
            hub?.hub?.({ to: s.id });
            back();
          }}
          onSimple={() => {
            settings.set({ home: "menu" });
            back();
            leaveHub();
          }}
        />
      )}
      {screen === "settings" && <SettingsScreen onBack={back} />}
      {screen === "credits" && <CreditsScreen nav={nav} />}
      {isLegal(screen) && <LegalScreen page={screen} onBack={back} />}
      {screen === "exit" && <ExitScreen nav={nav} />}
      {screen === "admin" && <AdminScreen nav={nav} />}
    </>
  );
  const over = (
    <>
      <RecoveryDialog />
      <Invites at={hub ? "hub" : undefined} />
      <SpeechBar />
      {toast && (
        <div
          className={`toast ${toast.info ? "info" : ""}`}
          role="alert"
          onClick={() => setToast(null)}
        >
          {toast.text}
        </div>
      )}
    </>
  );

  if (hub)
    return (
      <>
        <HubView
          conn={hub}
          start={at.current.last}
          panel={screen !== "menu" || !!acc.recovery}
          still={VAULTS.has(screen)}
          nav={nav}
          onStation={openStation}
          onLeave={() => {
            at.current.visited = false;
            at.current.last = undefined;
            leaveHub();
            back();
          }}
          onFail={(m) => {
            at.current.visited = false;
            leaveHub();
            settings.set({ home: "menu" });
            nav.error(`Die Basis läuft auf diesem Rechner nicht (${m}). Hier ist das einfache Menü.`);
          }}
        >
          {page}
        </HubView>
        <div className="hub-banners">{banners}</div>
        {over}
      </>
    );

  const title = !simple && screen === "menu";
  return (
    <div className="menu-root">
      <MenuBackground home={screen === "menu"} bay={!simple} />
      {title ? (
        <>
          {banners}
          <TitleScreen nav={nav} onEnter={() => void enterHub()} busy={entering} />
        </>
      ) : (
        <>
          <header className="topbar">
            <div className="logo" onClick={back}>
              <BrandMark size={34} />
              <Wordmark />
              <small>v{GAME.version}</small>
            </div>
            <div
              className={`server-state ${acc.server}`}
              title={acc.store ? `Speicher: ${acc.store}` : ""}
            >
              {OFFLINE_ONLY
                ? desktop ? "Ohne Gameserver – alle Offline-Modi" : "Offline-Testversion – ohne Gameserver"
                : acc.server === "online"
                  ? "Server online"
                  : acc.server === "offline"
                    ? "Server nicht erreichbar – Offline-Modi verfügbar"
                    : "Prüfe Server …"}
            </div>
            {acc.me && acc.server === "online" && <GroupBox screen={screen} nav={nav} />}
            {!OFFLINE_ONLY && <AccountBox nav={nav} />}
          </header>
          {banners}
          <main className="menu-main" ref={body}>
            {screen === "menu" && (
              <MainMenu
                nav={nav}
                onHub={() => {
                  settings.set({ home: "hub" });
                  void enterHub();
                }}
              />
            )}
            {page}
          </main>
          <footer className="menu-foot">
            <LegalLinks open={setScreen} />
          </footer>
        </>
      )}
      {over}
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

function MainMenu({ nav, onHub }: { nav: Nav; onHub: () => void }) {
  const all: { id: Screen; label: string; sub: string }[] = [
    {
      id: "play",
      label: "Play",
      sub: OFFLINE_ONLY
        ? "Training, Bots, Zombie Escape"
        : "Training, Offline gegen Bots, Online",
    },
    {
      id: "friends",
      label: "Squad Up",
      sub: "Gemeinsam in diesem Artefakt spielen",
    },
    { id: "ranked", label: "Ranked", sub: "5v5 · Matchmaking mit Wertung" },
    { id: "unranked", label: "Unranked", sub: "5v5 · lockeres Matchmaking" },
    { id: "zombie", label: "Zombie Escape", sub: "Koop gegen die Horde" },
    { id: "loadout", label: "Armory", sub: "Lackierungen und Quick Buy" },
    { id: "outfit", label: "Atelier", sub: "Figur, Kleidung, Handschuhe" },
    { id: "cases", label: "Depot", sub: "Kisten öffnen, Sammlung" },
    { id: "file", label: "Dossier", sub: "Stufe, Leute, Aufträge" },
    { id: "profile", label: "Profile", sub: "Konto, Rang, Verlauf" },
    { id: "leaderboard", label: "Leaderboard", sub: "Aktuelle Saison" },
    { id: "stats", label: "Stats", sub: "Deine Leistungswerte" },
    { id: "replays", label: "Replays", sub: "Matches noch einmal ansehen" },
    { id: "settings", label: "Settings", sub: "Steuerung, Grafik, Audio" },
    { id: "servers", label: "Servers", sub: "Laufende Server" },
    { id: "credits", label: "Credits", sub: "Lizenzen & Autoren der Assets" },
    { id: "exit", label: "Quit", sub: "" },
  ];
  // „Mit Freunden“ im Artefakt-Build immer (die Seite erklärt, falls kein Kanal kommt), sonst nur mit Live-Kanal
  const items = all.filter(
    (i) =>
      (!OFFLINE_ONLY || !ONLINE_SCREENS.has(i.id)) &&
      (i.id !== "friends" || friendsHere()),
  );
  return (
    <div className="menu-home">
      <nav className="main-menu" data-testid="main-menu">
        <button className="menu-card" onClick={() => nav.go("file")} title="Zum Dossier" data-testid="menu-card">
          <MyCard small />
        </button>
        <Button onClick={onHub} testId="menu-hub">
          <span className="mm-label">Enter the Island</span>
          <span className="mm-sub">Die begehbare Insel statt dieses Menüs</span>
        </Button>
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
            {desktop ? "Ohne Gameserver" : "Offline-Testversion"}: Ranked, Unranked, Serverliste, Konten und
            Ranglisten brauchen den Gameserver und sind hier ausgeblendet.
          </p>
        )}
      </nav>
      <section className="hero" aria-label="Spielvorstellung">
        <div className="hero-mark">
          <Wordmark big />
          <div className="hero-line" />
          <div className="hero-tag">{WORLD.motto}</div>
        </div>
        <MenuStage />
      </section>
    </div>
  );
}
