// Formular-Dialog: mehrere Textfelder (z. B. Bewerbungsfragen, Anzeige). Text nur über textContent/value.
export interface FormField {
  label: string;
  max: number;
  /** mehrzeilig (Standard) */
  lines?: number;
  placeholder?: string;
}

export interface FormOptions {
  title: string;
  intro: string;
  fields: FormField[];
  submit: string;
  /** Prüfen und absenden: Fehlertext zurückgeben (bleibt offen) oder null (schließt) */
  onSubmit: (values: string[]) => Promise<string | null> | string | null;
}

let open: HTMLElement | null = null;

export function formOpen(): boolean {
  return !!open;
}

export function closeForm(): void {
  open?.remove();
  open = null;
}

export function openForm(o: FormOptions, click: () => void): void {
  closeForm();
  const root = document.createElement('div');
  root.id = 'form-dialog';
  const sheet = document.createElement('div');
  sheet.className = 'fd-sheet';
  const h = document.createElement('div');
  h.className = 'fd-title';
  h.textContent = o.title;
  const intro = document.createElement('div');
  intro.className = 'fd-intro';
  intro.textContent = o.intro;
  sheet.append(h, intro);
  const inputs: HTMLTextAreaElement[] = [];
  o.fields.forEach((f, i) => {
    const lab = document.createElement('label');
    lab.className = 'fd-field';
    const q = document.createElement('span');
    q.className = 'fd-q';
    q.textContent = `${o.fields.length > 1 ? `${i + 1}. ` : ''}${f.label}`;
    const ta = document.createElement('textarea');
    ta.maxLength = f.max;
    ta.rows = f.lines ?? 2;
    ta.placeholder = f.placeholder ?? 'Deine Antwort …';
    const cnt = document.createElement('span');
    cnt.className = 'fd-count';
    const upd = () => { cnt.textContent = `${ta.value.length}/${f.max}`; };
    ta.addEventListener('input', upd);
    // Spiel-Tasten nicht auslösen, während man tippt
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    ta.addEventListener('keyup', (e) => e.stopPropagation());
    upd();
    lab.append(q, ta, cnt);
    sheet.appendChild(lab);
    inputs.push(ta);
  });
  const err = document.createElement('div');
  err.className = 'fd-err';
  const row = document.createElement('div');
  row.className = 'fd-row';
  const cancel = document.createElement('button');
  cancel.className = 'pbtn alt';
  cancel.textContent = 'Abbrechen';
  const ok = document.createElement('button');
  ok.className = 'pbtn';
  ok.textContent = o.submit;
  row.append(cancel, ok);
  sheet.append(err, row);
  root.appendChild(sheet);
  document.body.appendChild(root);
  open = root;
  cancel.addEventListener('click', () => { click(); closeForm(); });
  ok.addEventListener('click', async () => {
    click();
    ok.disabled = true;
    err.textContent = '';
    const res = await o.onSubmit(inputs.map((t) => t.value));
    ok.disabled = false;
    if (res) err.textContent = res;
    else closeForm();
  });
  setTimeout(() => inputs[0]?.focus(), 50);
}
