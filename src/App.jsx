import React, { useEffect, useMemo, useState } from "react";

const API_KEY = import.meta.env.VITE_GOOGLE_API_KEY;
const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const APP_ID = import.meta.env.VITE_GOOGLE_APP_ID;

const SCOPES = "https://www.googleapis.com/auth/drive";
const STORAGE_KEY = "memory_guardian_session_v2";

export default function App() {
  const [pickerReady, setPickerReady] = useState(false);
  const [gisReady, setGisReady] = useState(false);
  const [tokenClient, setTokenClient] = useState(null);

  const [error, setError] = useState("");
  const [items, setItems] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  const [kept, setKept] = useState(0);
  const [reviewedLater, setReviewedLater] = useState(0);
  const [markedDelete, setMarkedDelete] = useState(0);

  const [decisionLog, setDecisionLog] = useState([]);
  const [reviewMode, setReviewMode] = useState("noise-first"); // noise-first | all

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setItems(parsed.items || []);
        setCurrentIndex(parsed.currentIndex || 0);
        setKept(parsed.kept || 0);
        setReviewedLater(parsed.reviewedLater || 0);
        setMarkedDelete(parsed.markedDelete || 0);
        setDecisionLog(parsed.decisionLog || []);
        setReviewMode(parsed.reviewMode || "noise-first");
      } catch (e) {
        console.error("Errore caricamento sessione salvata", e);
      }
    }
  }, []);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        items,
        currentIndex,
        kept,
        reviewedLater,
        markedDelete,
        decisionLog,
        reviewMode,
      })
    );
  }, [items, currentIndex, kept, reviewedLater, markedDelete, decisionLog, reviewMode]);

  useEffect(() => {
    const checkGoogle = setInterval(() => {
      if (window.gapi?.load && !pickerReady) {
        window.gapi.load("picker", {
          callback: () => setPickerReady(true),
        });
      }

      if (window.google?.accounts?.oauth2 && !gisReady && CLIENT_ID) {
        const client = window.google.accounts.oauth2.initTokenClient({
          client_id: CLIENT_ID,
          scope: SCOPES,
          callback: () => {},
        });
        setTokenClient(client);
        setGisReady(true);
      }

      if ((window.gapi?.load || pickerReady) && (window.google?.accounts?.oauth2 || gisReady)) {
        clearInterval(checkGoogle);
      }
    }, 300);

    return () => clearInterval(checkGoogle);
  }, [pickerReady, gisReady]);

  useEffect(() => {
    function onKeyDown(event) {
      if (!currentItem) return;

      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea") return;

      if (event.key === "a" || event.key === "A" || event.key === "ArrowLeft") {
        event.preventDefault();
        registerDecision("keep");
      }

      if (event.key === "s" || event.key === "S" || event.key === "ArrowUp") {
        event.preventDefault();
        registerDecision("review");
      }

      if (event.key === "d" || event.key === "D" || event.key === "ArrowRight") {
        event.preventDefault();
        registerDecision("delete");
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function bytesToReadable(bytes) {
    const n = Number(bytes || 0);
    if (!n) return "n/d";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function getPreviewUrl(file) {
    return file.thumbnailLink || "";
  }

  function getDaysOld(file) {
    const modified = file.modifiedTime
      ? new Date(file.modifiedTime)
      : file.lastModified
        ? new Date(file.lastModified)
        : null;

    if (!modified) return 0;
    return Math.floor((Date.now() - modified.getTime()) / (1000 * 60 * 60 * 24));
  }

  function classifyNoise(file) {
    const name = (file.name || "").toLowerCase();
    const path = (file.path || "").toLowerCase();
    const mime = file.mimeType || file.type || "";
    const size = Number(file.size || 0);
    const daysOld = getDaysOld(file);

    let score = 10;
    const reasons = [];
    const badges = [];

    if (name.includes("screenshot") || name.includes("schermata")) {
      score += 35;
      reasons.push("Sembra uno screenshot");
      badges.push("Screenshot");
    }

    if (mime.startsWith("image/")) {
      score += 10;
      reasons.push("È un'immagine");
    }

    if (mime.startsWith("video/")) {
      score += 5;
      reasons.push("È un video");
    }

    if (mime === "application/pdf") {
      score -= 20;
      reasons.push("PDF: da trattare con prudenza");
      badges.push("Documento");
    }

    if (size > 0 && size < 200 * 1024) {
      score += 30;
      reasons.push("File molto leggero");
      badges.push("Microfile");
    } else if (size < 1500000) {
      score += 10;
      reasons.push("File leggero");
      badges.push("Leggero");
    }

    if (daysOld > 365) {
      score += 20;
      reasons.push("Molto vecchio");
      badges.push("Vecchio");
    } else if (daysOld > 180) {
      score += 12;
      reasons.push("Non modificato da oltre 6 mesi");
      badges.push("Stagnante");
    }

    if (
      name.startsWith("img_") ||
      name.startsWith("dsc_") ||
      name.startsWith("whatsapp") ||
      name.startsWith("image") ||
      name.startsWith("photo") ||
      name.startsWith("scan") ||
      name.startsWith("document") ||
      /^\d+\.(jpg|jpeg|png|webp|gif)$/i.test(name)
    ) {
      score += 10;
      reasons.push("Nome generico");
      badges.push("Nome generico");
    }

    if (
      path.includes("download") ||
      path.includes("whatsapp") ||
      path.includes("temp") ||
      path.includes("cache") ||
      path.includes("shared") ||
      path.includes("ricevuti")
    ) {
      score += 15;
      reasons.push("Proviene da area tipicamente rumorosa");
      badges.push("Area rumorosa");
    }

    if (
      name.includes("meme") ||
      name.includes("sticker") ||
      name.includes("thumb") ||
      name.includes("miniatura") ||
      name.includes("cover") ||
      name.includes("icon")
    ) {
      score += 20;
      reasons.push("Possibile contenuto usa-e-getta");
      badges.push("Usa-e-getta");
    }

    if (mime.startsWith("image/") && size > 8 * 1024 * 1024) {
      score -= 10;
      reasons.push("Immagine pesante: prudenza");
      badges.push("Pesante");
    }

    if (name.includes("final") || name.includes("definitivo") || name.includes("signed")) {
      score -= 15;
      reasons.push("Sembra una versione importante");
      badges.push("Importante");
    }

    score = Math.max(0, Math.min(100, score));

    return {
      ...file,
      score,
      reasons,
      badges,
      previewUrl: getPreviewUrl(file),
      daysOld,
    };
  }

  async function loadDriveFile(fileId, token) {
    const url = new URL(`https://www.googleapis.com/drive/v3/files/${fileId}`);
    url.searchParams.set(
      "fields",
      "id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink,iconLink"
    );

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!res.ok) {
      throw new Error(`Drive API error ${res.status}`);
    }

    return res.json();
  }

  function sortForMode(inputItems, mode) {
    const copy = [...inputItems];
    if (mode === "noise-first") {
      copy.sort((a, b) => b.score - a.score);
    }
    return copy;
  }

  function resetSession(loadedItems, mode = reviewMode) {
    const sorted = sortForMode(loadedItems, mode);
    setItems(sorted);
    setCurrentIndex(0);
    setKept(0);
    setReviewedLater(0);
    setMarkedDelete(0);
    setDecisionLog([]);
    setError("");
  }

  function clearSession() {
    setItems([]);
    setCurrentIndex(0);
    setKept(0);
    setReviewedLater(0);
    setMarkedDelete(0);
    setDecisionLog([]);
    setError("");
    localStorage.removeItem(STORAGE_KEY);
  }

  function openPicker(token) {
    if (!window.google?.picker) {
      setError("Google Picker non è pronto.");
      return;
    }

    const view = new window.google.picker.DocsView(window.google.picker.ViewId.DOCS)
      .setIncludeFolders(true)
      .setSelectFolderEnabled(false);

    const picker = new window.google.picker.PickerBuilder()
      .setAppId(APP_ID)
      .setOAuthToken(token)
      .setDeveloperKey(API_KEY)
      .addView(view)
      .enableFeature(window.google.picker.Feature.MULTISELECT_ENABLED)
      .setTitle("Seleziona uno o più file da Google Drive")
      .setCallback(async (data) => {
        if (!window.google?.picker) return;

        if (data.action === window.google.picker.Action.PICKED) {
          try {
            const pickedDocs = data.docs || [];
            const loadedFiles = await Promise.all(
              pickedDocs.map((doc) => loadDriveFile(doc.id, token))
            );

            const scored = loadedFiles.map((f) =>
              classifyNoise({
                ...f,
                source: "drive",
                path: f.name,
              })
            );

            resetSession(scored, reviewMode);
          } catch (err) {
            console.error(err);
            setError("Errore nel caricamento dei file da Drive.");
          }
        }
      })
      .build();

    picker.setVisible(true);
  }

  function handleDriveClick() {
    setError("");

    if (!API_KEY || !CLIENT_ID || !APP_ID) {
      setError("Controlla il file .env: manca almeno una chiave.");
      return;
    }

    if (!pickerReady) {
      setError("Google Picker non è ancora pronto. Riprova tra un secondo.");
      return;
    }

    if (!gisReady || !tokenClient) {
      setError("Login Google non pronto.");
      return;
    }

    tokenClient.callback = (response) => {
      if (response.error) {
        console.error(response);
        setError("Accesso Google non riuscito.");
        return;
      }

      const token = response.access_token;
      openPicker(token);
    };

    tokenClient.requestAccessToken({ prompt: "consent" });
  }

  function handleLocalFiles(event) {
    try {
      const selectedFiles = Array.from(event.target.files || []);
      if (!selectedFiles.length) return;

      const loaded = selectedFiles.map((file) => {
        const isPreviewable =
          file.type.startsWith("image/") || file.type.startsWith("video/");

        return classifyNoise({
          id: `${file.name}-${file.size}-${file.lastModified}`,
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          lastModified: file.lastModified,
          thumbnailLink: isPreviewable ? URL.createObjectURL(file) : "",
          source: "local",
          path: file.webkitRelativePath || file.name,
        });
      });

      resetSession(loaded, reviewMode);
      event.target.value = "";
    } catch (err) {
      console.error(err);
      setError("Errore nel caricamento della cartella locale.");
    }
  }

  function applyMode(mode) {
    setReviewMode(mode);
    const resorted = sortForMode(items, mode);
    setItems(resorted);
    setCurrentIndex(0);
  }

  const currentItem = items[currentIndex];

  function registerDecision(action) {
    if (!currentItem) return;

    if (action === "keep") setKept((v) => v + 1);
    if (action === "review") setReviewedLater((v) => v + 1);
    if (action === "delete") setMarkedDelete((v) => v + 1);

    const entry = {
      id: currentItem.id,
      name: currentItem.name,
      path: currentItem.path || currentItem.name,
      size: currentItem.size || 0,
      action,
      source: currentItem.source,
      score: currentItem.score,
      timestamp: new Date().toISOString(),
    };

    setDecisionLog((prev) => [entry, ...prev]);
    setCurrentIndex((prev) => prev + 1);
  }

  const processed = useMemo(
    () => kept + reviewedLater + markedDelete,
    [kept, reviewedLater, markedDelete]
  );

  const savedPotential = useMemo(() => {
    return decisionLog
      .filter((entry) => entry.action === "delete")
      .reduce((sum, entry) => sum + Number(entry.size || 0), 0);
  }, [decisionLog]);

  function getPriorityLabel(score) {
    if (score <= 30) return "Bassa";
    if (score <= 60) return "Media";
    return "Alta";
  }

  function getPriorityColors(score) {
    if (score <= 30) {
      return { bg: "#dcfce7", fg: "#166534" };
    }
    if (score <= 60) {
      return { bg: "#fef3c7", fg: "#92400e" };
    }
    return { bg: "#fee2e2", fg: "#b91c1c" };
  }

  const sessionSource = currentItem?.source || items[0]?.source || "";
  const priorityColors = currentItem ? getPriorityColors(currentItem.score) : null;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "linear-gradient(180deg, #eef4f8 0%, #f8fafc 100%)",
        padding: "24px 16px",
        fontFamily: "Inter, Arial, sans-serif",
        color: "#0f172a",
      }}
    >
      <div style={{ maxWidth: 1260, margin: "0 auto" }}>
        <div
          style={{
            background: "linear-gradient(135deg, #0f2a47 0%, #153f6b 100%)",
            color: "white",
            borderRadius: 24,
            padding: 24,
            boxShadow: "0 18px 50px rgba(15, 42, 71, 0.18)",
            marginBottom: 20,
          }}
        >
          <div style={{ fontSize: 18, opacity: 0.85, marginBottom: 6 }}>
            by lessisgreen
          </div>
          <h1 style={{ margin: 0, fontSize: 42, lineHeight: 1.05 }}>Memory Guardian</h1>
          <p style={{ marginTop: 12, marginBottom: 0, fontSize: 18, opacity: 0.92 }}>
            Revisione intelligente di file da Google Drive o da archivio locale.
          </p>
          <p style={{ marginTop: 10, marginBottom: 0, fontSize: 14, opacity: 0.85 }}>
            Modalità prova: le decisioni vengono solo salvate nel browser. Nessun file viene modificato.
          </p>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "300px 1fr 320px",
            gap: 20,
            alignItems: "start",
          }}
        >
          <div
            style={{
              background: "white",
              borderRadius: 20,
              padding: 20,
              boxShadow: "0 10px 30px rgba(15, 23, 42, 0.08)",
            }}
          >
            <h2 style={{ marginTop: 0, fontSize: 22 }}>Sorgente</h2>

            <button onClick={handleDriveClick} style={primaryButtonStyle}>
              Apri Google Drive
            </button>

            <label
              style={{
                ...secondaryButtonStyle,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                marginTop: 12,
                textAlign: "center",
                minHeight: 48,
              }}
            >
              Apri cartella locale
              <input
                type="file"
                multiple
                webkitdirectory=""
                directory=""
                onChange={handleLocalFiles}
                style={{ display: "none" }}
              />
            </label>

            <div style={{ marginTop: 22 }}>
              <h3 style={{ marginBottom: 10, fontSize: 18 }}>Modalità revisione</h3>

              <button
                onClick={() => applyMode("noise-first")}
                style={{
                  ...modeButtonStyle,
                  background: reviewMode === "noise-first" ? "#dbeafe" : "#f8fafc",
                  borderColor: reviewMode === "noise-first" ? "#93c5fd" : "#e2e8f0",
                  color: reviewMode === "noise-first" ? "#1d4ed8" : "#0f172a",
                }}
              >
                Revisione rapida rumore
              </button>

              <button
                onClick={() => applyMode("all")}
                style={{
                  ...modeButtonStyle,
                  marginTop: 10,
                  background: reviewMode === "all" ? "#dbeafe" : "#f8fafc",
                  borderColor: reviewMode === "all" ? "#93c5fd" : "#e2e8f0",
                  color: reviewMode === "all" ? "#1d4ed8" : "#0f172a",
                }}
              >
                Tutti i file
              </button>

              <div
                style={{
                  marginTop: 12,
                  padding: 12,
                  borderRadius: 12,
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  fontSize: 13,
                  color: "#475569",
                  lineHeight: 1.5,
                }}
              >
                In modalità rumore, l’app mette prima i file più probabilmente inutili.
              </div>
            </div>

            <div style={{ marginTop: 20 }}>
              <h3 style={{ marginBottom: 10, fontSize: 18 }}>Statistiche sessione</h3>
              <StatRow label="Conservati" value={kept} color="#15803d" />
              <StatRow label="Rivedi dopo" value={reviewedLater} color="#b45309" />
              <StatRow label="Segnati elimina" value={markedDelete} color="#b91c1c" />
              <StatRow label="Processati" value={processed} color="#1d4ed8" />
              <StatRow label="Spazio potenziale" value={bytesToReadable(savedPotential)} color="#334155" />
            </div>

            <div
              style={{
                marginTop: 20,
                padding: 14,
                borderRadius: 14,
                background: "#f8fafc",
                border: "1px solid #e2e8f0",
                fontSize: 14,
                lineHeight: 1.5,
              }}
            >
              <strong>Tasti rapidi</strong>
              <div style={{ marginTop: 8 }}>
                A = Conserva<br />
                S = Rivedi<br />
                D = Segna elimina
              </div>
            </div>

            <button
              onClick={clearSession}
              style={{ ...dangerGhostButtonStyle, marginTop: 18 }}
            >
              Azzera sessione
            </button>
          </div>

          <div
            style={{
              background: "white",
              borderRadius: 20,
              padding: 20,
              boxShadow: "0 10px 30px rgba(15, 23, 42, 0.08)",
              minHeight: 680,
            }}
          >
            {error && (
              <div
                style={{
                  background: "#fef2f2",
                  color: "#b91c1c",
                  border: "1px solid #fecaca",
                  padding: 12,
                  borderRadius: 12,
                  marginBottom: 16,
                }}
              >
                {error}
              </div>
            )}

            {!currentItem && items.length === 0 && (
              <div
                style={{
                  minHeight: 560,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  color: "#475569",
                  padding: 24,
                }}
              >
                <div>
                  <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 10 }}>
                    Nessun file caricato
                  </div>
                  <div style={{ fontSize: 16 }}>
                    Scegli Google Drive oppure carica una cartella locale per iniziare la revisione.
                  </div>
                </div>
              </div>
            )}

            {currentItem && (
              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 16,
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <div style={{ fontSize: 14, color: "#64748b" }}>
                      Sorgente: {sessionSource === "drive" ? "Google Drive" : "Archivio locale"}
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 700 }}>
                      File {currentIndex + 1} di {items.length}
                    </div>
                  </div>

                  <div
                    style={{
                      background: priorityColors.bg,
                      color: priorityColors.fg,
                      padding: "10px 14px",
                      borderRadius: 999,
                      fontWeight: 700,
                    }}
                  >
                    Priorità di revisione: {getPriorityLabel(currentItem.score)} ({currentItem.score}%)
                  </div>
                </div>

                <div
                  style={{
                    border: "1px solid #e2e8f0",
                    borderRadius: 18,
                    overflow: "hidden",
                    background: "#fff",
                  }}
                >
                  <div
                    style={{
                      height: 360,
                      background: "#f1f5f9",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {currentItem.previewUrl ? (
                      currentItem.mimeType?.startsWith("video/") ? (
                        <video
                          src={currentItem.previewUrl}
                          controls
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      ) : (
                        <img
                          src={currentItem.previewUrl}
                          alt={currentItem.name}
                          style={{ width: "100%", height: "100%", objectFit: "cover" }}
                        />
                      )
                    ) : (
                      <div style={{ textAlign: "center", color: "#64748b", padding: 20 }}>
                        <div style={{ fontSize: 18, fontWeight: 700 }}>Anteprima non disponibile</div>
                        <div style={{ marginTop: 8 }}>{currentItem.mimeType}</div>
                      </div>
                    )}
                  </div>

                  <div style={{ padding: 18 }}>
                    <div style={{ fontSize: 28, fontWeight: 700, marginBottom: 8 }}>
                      {currentItem.name}
                    </div>

                    <div
                      style={{
                        fontSize: 13,
                        color: "#64748b",
                        marginBottom: 16,
                        wordBreak: "break-word",
                      }}
                    >
                      {currentItem.path}
                    </div>

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr 1fr",
                        gap: 12,
                        marginBottom: 16,
                      }}
                    >
                      <MetaBox label="Tipo" value={currentItem.mimeType || "n/d"} />
                      <MetaBox label="Dimensione" value={bytesToReadable(currentItem.size)} />
                      <MetaBox label="Età stimata" value={currentItem.daysOld ? `${currentItem.daysOld} giorni` : "n/d"} />
                    </div>

                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontWeight: 700, marginBottom: 8 }}>Badge prefiltro</div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        {currentItem.badges?.length ? (
                          currentItem.badges.map((badge, i) => (
                            <span key={i} style={badgeStyle}>
                              {badge}
                            </span>
                          ))
                        ) : (
                          <span style={badgeStyle}>Nessun badge</span>
                        )}
                      </div>
                    </div>

                    <div style={{ marginBottom: 16 }}>
                      <div style={{ fontWeight: 700, marginBottom: 8 }}>Indizi</div>
                      <ul style={{ marginTop: 0, paddingLeft: 22, lineHeight: 1.6 }}>
                        {currentItem.reasons.length ? (
                          currentItem.reasons.map((reason, i) => <li key={i}>{reason}</li>)
                        ) : (
                          <li>Nessun indizio specifico</li>
                        )}
                      </ul>
                    </div>

                    {currentItem.webViewLink ? (
                      <p style={{ marginTop: 0 }}>
                        <a href={currentItem.webViewLink} target="_blank" rel="noreferrer">
                          Apri su Drive
                        </a>
                      </p>
                    ) : null}

                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(3, 1fr)",
                        gap: 12,
                        marginTop: 18,
                      }}
                    >
                      <button
                        onClick={() => registerDecision("keep")}
                        style={{
                          ...decisionButtonStyle,
                          background: "#dcfce7",
                          color: "#166534",
                          borderColor: "#86efac",
                        }}
                      >
                        A · Conserva
                      </button>
                      <button
                        onClick={() => registerDecision("review")}
                        style={{
                          ...decisionButtonStyle,
                          background: "#fef3c7",
                          color: "#92400e",
                          borderColor: "#fcd34d",
                        }}
                      >
                        S · Rivedi
                      </button>
                      <button
                        onClick={() => registerDecision("delete")}
                        style={{
                          ...decisionButtonStyle,
                          background: "#fee2e2",
                          color: "#b91c1c",
                          borderColor: "#fca5a5",
                        }}
                      >
                        D · Segna elimina
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!currentItem && items.length > 0 && currentIndex >= items.length && (
              <div
                style={{
                  minHeight: 560,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  padding: 24,
                }}
              >
                <div>
                  <div style={{ fontSize: 30, fontWeight: 700, marginBottom: 10 }}>
                    Revisione completata
                  </div>
                  <div style={{ color: "#475569", fontSize: 17, marginBottom: 20 }}>
                    Hai esaminato tutti i file caricati in questa sessione.
                  </div>
                  <button onClick={clearSession} style={primaryButtonStyle}>
                    Nuova sessione
                  </button>
                </div>
              </div>
            )}
          </div>

          <div
            style={{
              background: "white",
              borderRadius: 20,
              padding: 20,
              boxShadow: "0 10px 30px rgba(15, 23, 42, 0.08)",
              minHeight: 680,
            }}
          >
            <h2 style={{ marginTop: 0, fontSize: 22 }}>Decisioni salvate</h2>
            <div style={{ fontSize: 14, color: "#64748b", marginBottom: 14 }}>
              Solo simulate. Nessuna modifica reale ai file.
            </div>

            <div style={{ maxHeight: 600, overflow: "auto" }}>
              {decisionLog.length === 0 ? (
                <div
                  style={{
                    color: "#64748b",
                    fontSize: 14,
                    padding: 14,
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: 12,
                  }}
                >
                  Le tue decisioni appariranno qui.
                </div>
              ) : (
                decisionLog.map((entry, index) => (
                  <div
                    key={`${entry.id}-${index}`}
                    style={{
                      padding: 12,
                      border: "1px solid #e2e8f0",
                      borderRadius: 12,
                      marginBottom: 10,
                      background: "#fff",
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 6 }}>{entry.name}</div>
                    <div style={{ fontSize: 12, color: "#64748b", marginBottom: 8, wordBreak: "break-word" }}>
                      {entry.path}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span style={{ fontSize: 13, color: "#475569" }}>
                        {entry.action === "keep" && "Conserva"}
                        {entry.action === "review" && "Rivedi"}
                        {entry.action === "delete" && "Segna elimina"}
                      </span>
                      <span style={{ fontSize: 12, color: "#64748b" }}>
                        {bytesToReadable(entry.size)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatRow({ label, value, color }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        padding: "8px 0",
        borderBottom: "1px solid #e2e8f0",
        fontSize: 15,
      }}
    >
      <span>{label}</span>
      <strong style={{ color }}>{value}</strong>
    </div>
  );
}

function MetaBox({ label, value }) {
  return (
    <div
      style={{
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
        borderRadius: 14,
        padding: 12,
      }}
    >
      <div style={{ fontSize: 13, color: "#64748b", marginBottom: 6 }}>{label}</div>
      <div style={{ fontWeight: 700, wordBreak: "break-word" }}>{value}</div>
    </div>
  );
}

const primaryButtonStyle = {
  width: "100%",
  padding: "12px 14px",
  background: "#1d4ed8",
  color: "white",
  border: "none",
  borderRadius: 12,
  fontSize: 15,
  fontWeight: 700,
  cursor: "pointer",
  boxSizing: "border-box",
  minHeight: 48,
  lineHeight: 1.2,
};

const secondaryButtonStyle = {
  width: "100%",
  padding: "12px 14px",
  background: "#e2e8f0",
  color: "#0f172a",
  border: "1px solid #cbd5e1",
  borderRadius: 12,
  fontSize: 15,
  fontWeight: 700,
  cursor: "pointer",
  boxSizing: "border-box",
  lineHeight: 1.2,
};

const dangerGhostButtonStyle = {
  width: "100%",
  padding: "12px 14px",
  background: "#fff",
  color: "#b91c1c",
  border: "1px solid #fecaca",
  borderRadius: 12,
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
  boxSizing: "border-box",
};

const decisionButtonStyle = {
  padding: "12px 10px",
  borderRadius: 12,
  border: "1px solid",
  fontSize: 15,
  fontWeight: 700,
  cursor: "pointer",
};

const modeButtonStyle = {
  width: "100%",
  padding: "12px 14px",
  borderRadius: 12,
  border: "1px solid #e2e8f0",
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
  textAlign: "left",
};

const badgeStyle = {
  display: "inline-block",
  padding: "6px 10px",
  borderRadius: 999,
  background: "#eef2ff",
  color: "#3730a3",
  fontSize: 12,
  fontWeight: 700,
  border: "1px solid #c7d2fe",
};