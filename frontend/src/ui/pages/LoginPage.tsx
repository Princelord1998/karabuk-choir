import { useState } from "react";
import { go } from "../router";
import type { ProgramGateway } from "../../application/ProgramGateway";

type Props = {
  gateway: ProgramGateway;
  onLogin: (email: string, password: string) => Promise<void>;
};

export function LoginPage({ gateway, onLogin }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"login" | "checking" | "claim">("login");
  const [code, setCode] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true); setError(null);
    try { await onLogin(email, password); go("/programme"); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const beginFirstAccess = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      if (await gateway.checkInvitation(email)) {
        setMode("claim");
      } else {
        setError("Aucune invitation valide pour cette adresse. Vérifiez l’adresse ou demandez un nouveau code à l’administrateur.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const claimInvitation = async () => {
    setBusy(true); setError(null); setNotice(null);
    try {
      if (password.length < 8) throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
      if (password !== confirmation) throw new Error("Les mots de passe ne correspondent pas.");
      await gateway.claimInvitation(email, code, password);
      setMode("login");
      setCode("");
      setConfirmation("");
      setPassword("");
      setNotice("Compte activé. Connectez-vous avec votre nouveau mot de passe.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card narrow">
      <h2>Connexion</h2>
      <p className="muted">Réservée aux responsables de la chorale. Les visiteurs peuvent consulter les chants et les programmes sans se connecter.</p>
      <label className="field">E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus /></label>
      {mode === "claim" ? (
        <>
          <p className="muted">Invitation trouvée. Saisissez le code que l’administrateur vous a transmis, puis choisissez votre mot de passe.</p>
          <label className="field">Code d’activation
            <input autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <label className="field">Créer un mot de passe
            <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label className="field">Confirmer le mot de passe
            <input type="password" autoComplete="new-password" value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void claimInvitation()} />
          </label>
        </>
      ) : mode === "login" ? (
        <label className="field">Mot de passe
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void submit()} />
        </label>
      ) : null}
      {notice && <p className="muted">{notice}</p>}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {mode === "login" && <>
          <button disabled={busy || !email || !password} onClick={() => void submit()}>{busy ? "Connexion…" : "Se connecter"}</button>
          <button className="ghost" disabled={busy || !email} onClick={() => void beginFirstAccess()}>Première connexion</button>
        </>}
        {mode === "claim" && <>
          <button disabled={busy || !email || !code || !password || !confirmation} onClick={() => void claimInvitation()}>
            {busy ? "Activation…" : "Créer mon compte"}
          </button>
          <button className="ghost" disabled={busy} onClick={() => { setMode("login"); setError(null); }}>Retour</button>
        </>}
      </div>
    </div>
  );
}
