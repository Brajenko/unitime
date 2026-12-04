import { Brand } from "../Brand";
import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { connectWithPassword, connectLink, fetchConnection, selectCollections } from "../api";
import type { Connection } from "../types";

type Step = "tiles" | "yandex" | "apple" | "link" | "select";

export function ConnectWizard() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>(initialStep(params));
  const [connection, setConnection] = useState<Connection | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(oauthError(params));
  const [pending, setPending] = useState(false);
  const [email, setEmail] = useState("");
  const [appPassword, setAppPassword] = useState("");
  const [linkUrl, setLinkUrl] = useState("");

  useEffect(() => {
    const connectionId = params.get("connection_id");
    if (!connectionId) {
      return;
    }
    fetchConnection(connectionId)
      .then((payload) => {
        setConnection(payload);
        setSelected(new Set(payload.collections.filter((item) => item.selected).map((item) => item.id)));
        setStep("select");
      })
      .catch((reason: Error) => setError(reason.message));
  }, [params]);

  return (
    <div className="page">
      <div className="card wizard">
        <Brand />
        <h1 className="wizard-title">Подключить календарь</h1>
        {error ? <p className="error">{error}</p> : null}
        {step === "tiles" ? <Tiles onYandex={() => setStep("yandex")} onApple={() => setStep("apple")} onLink={() => setStep("link")} /> : null}
        {step === "link" ? (
          <LinkForm
            url={linkUrl}
            pending={pending}
            onUrl={setLinkUrl}
            onBack={() => setStep("tiles")}
            onSubmit={(event) => submitLink(event, linkUrl, setPending, setError, setConnection, setSelected, setStep)}
          />
        ) : null}
        {(step === "apple" || step === "yandex") ? (
          <PasswordForm
            provider={step}
            email={email}
            appPassword={appPassword}
            pending={pending}
            onEmail={setEmail}
            onPassword={setAppPassword}
            onBack={() => setStep("tiles")}
            onSubmit={(event) => submitPassword(event, step, email, appPassword, setPending, setError, setConnection, setSelected, setStep)}
          />
        ) : null}
        {step === "select" && connection ? (
          <SelectForm
            connection={connection}
            selected={selected}
            pending={pending}
            onToggle={(id) => toggleSelected(id, selected, setSelected)}
            onBack={() => setStep("tiles")}
            onSubmit={() => submitSelect(connection.id, selected, setPending, setError, navigate)}
          />
        ) : null}
      </div>
    </div>
  );
}

function Tiles({ onApple, onLink, onYandex }: { onYandex: () => void; onApple: () => void; onLink: () => void }) {
  return (
    <div>
      <div className="tiles">
        <a className="tile" href="/api/connections/google/start">
          Google
        </a>
        <button type="button" className="tile" onClick={onYandex}>Яндекс</button>
        <button type="button" className="tile" onClick={onApple}>
          Apple
        </button>
        <button type="button" className="tile" onClick={onLink}>
          Ссылка на календарь
        </button>
      </div>
      <Link className="text-btn" to="/">
        Назад к сетке
      </Link>
    </div>
  );
}

function LinkForm(props: {
  url: string;
  pending: boolean;
  onUrl: (value: string) => void;
  onBack: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <form className="stack" onSubmit={props.onSubmit}>
      <p className="muted">
        Вставьте публичную ссылку на календарь.
      </p>
      <label className="field">
        Ссылка (https:// или webcal://)
        <input value={props.url} onChange={(event) => props.onUrl(event.target.value)} type="text" required />
      </label>
      <div className="row-actions">
        <button type="button" className="text-btn" onClick={props.onBack}>
          Назад
        </button>
        <button type="submit" className="primary" disabled={props.pending}>
          {props.pending ? "Проверяем…" : "Продолжить"}
        </button>
      </div>
    </form>
  );
}

function PasswordForm(props: {
  provider: "apple" | "yandex";
  email: string;
  appPassword: string;
  pending: boolean;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
  onBack: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <form className="stack" onSubmit={props.onSubmit}>
      <p className="muted">
        {props.provider === "apple" ? "Создайте пароль приложения в Apple ID." : "В Яндекс ID создайте пароль приложения для Календаря."}
      </p>
      <a className="inline-link" href={props.provider === "apple" ? "https://account.apple.com" : "https://id.yandex.ru/security/app-passwords"} target="_blank" rel="noreferrer">
        Создать пароль приложения
      </a>
      <label className="field">
        {props.provider === "apple" ? "Email Apple ID" : "Email Яндекса"}
        <input value={props.email} onChange={(event) => props.onEmail(event.target.value)} type="email" required />
      </label>
      <label className="field">
        Пароль приложения
        <input
          value={props.appPassword}
          onChange={(event) => props.onPassword(event.target.value)}
          type="password"
          required
          minLength={8}
        />
      </label>
      <div className="row-actions">
        <button type="button" className="text-btn" onClick={props.onBack}>
          Назад
        </button>
        <button type="submit" className="primary" disabled={props.pending}>
          {props.pending ? "Проверяем…" : "Продолжить"}
        </button>
      </div>
    </form>
  );
}

function SelectForm(props: {
  connection: Connection;
  selected: Set<string>;
  pending: boolean;
  onToggle: (id: string) => void;
  onBack: () => void;
  onSubmit: () => void;
}) {
  return (
    <div className="stack">
      {props.connection.collections.length ? (
        <p className="muted">Выберите календари. Unitime импортирует только занятость.</p>
      ) : (
        <p role="alert" className="error">
          {props.connection.last_error
            ? `Не удалось получить список календарей. ${props.connection.last_error}`
            : "Провайдер не вернул доступных календарей."}
        </p>
      )}
      <ul className="check-list">
        {props.connection.collections.map((item) => (
          <li key={item.id}>
            <label className="check-row">
              <input
                type="checkbox"
                checked={props.selected.has(item.id)}
                onChange={() => props.onToggle(item.id)}
              />
              {item.name}
            </label>
          </li>
        ))}
      </ul>
      <div className="row-actions">
        <button type="button" className="text-btn" onClick={props.onBack}>
          Назад
        </button>
        <button type="button" className="primary" disabled={props.pending || !props.connection.collections.length} onClick={props.onSubmit}>
          {props.pending ? "Подключаем…" : "Подключить"}
        </button>
      </div>
    </div>
  );
}

function initialStep(params: URLSearchParams): Step {
  if (params.get("connection_id") || params.get("step") === "select") {
    return "select";
  }
  return "tiles";
}

function oauthError(params: URLSearchParams): string | null {
  const code = params.get("error");
  if (!code) {
    return null;
  }
  if (code === "invalid_scope") {
    return "Провайдер отклонил запрошенные права. Проверьте разрешения OAuth-приложения.";
  }
  if (code === "oauth") {
    return "Вход отменён.";
  }
  if (code === "state") {
    return "Сессия входа истекла, попробуйте ещё раз.";
  }
  if (code === "google_config") {
    return "В .env не заданы GOOGLE_CLIENT_ID и GOOGLE_CLIENT_SECRET.";
  }
  return "Не удалось получить доступ к календарю.";
}

function submitPassword(
  event: FormEvent,
  provider: "apple" | "yandex",
  email: string,
  appPassword: string,
  setPending: (value: boolean) => void,
  setError: (value: string | null) => void,
  setConnection: (value: Connection) => void,
  setSelected: (value: Set<string>) => void,
  setStep: (value: Step) => void,
) {
  event.preventDefault();
  setPending(true);
  setError(null);
  connectWithPassword(email, appPassword, provider)
    .then((payload) => {
      setConnection(payload);
      setSelected(new Set(payload.collections.filter((item) => item.selected).map((item) => item.id)));
      setStep("select");
    })
    .catch((reason: Error) => setError(reason.message))
    .finally(() => setPending(false));
}

function submitLink(
  event: FormEvent,
  url: string,
  setPending: (value: boolean) => void,
  setError: (value: string | null) => void,
  setConnection: (value: Connection) => void,
  setSelected: (value: Set<string>) => void,
  setStep: (value: Step) => void,
) {
  event.preventDefault();
  setPending(true);
  setError(null);
  connectLink(url)
    .then((payload) => {
      setConnection(payload);
      setSelected(new Set(payload.collections.filter((item) => item.selected).map((item) => item.id)));
      setStep("select");
    })
    .catch((reason: Error) => setError(reason.message))
    .finally(() => setPending(false));
}

function toggleSelected(id: string, selected: Set<string>, setSelected: (value: Set<string>) => void) {
  const next = new Set(selected);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  setSelected(next);
}

function submitSelect(
  connectionId: string,
  selected: Set<string>,
  setPending: (value: boolean) => void,
  setError: (value: string | null) => void,
  navigate: ReturnType<typeof useNavigate>,
) {
  setPending(true);
  selectCollections(connectionId, Array.from(selected))
    .then(() => navigate("/"))
    .catch((reason: Error) => setError(reason.message))
    .finally(() => setPending(false));
}
