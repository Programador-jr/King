/* Editor das mensagens de ticket: o painel com o botão de abrir e as mensagens de abertura e fechamento usam o mesmo formulário. */
(() => {
  const data = JSON.parse(document.getElementById("ticket-editor-data").textContent);
  const preview = document.getElementById("message-preview");
  let sequence = 0;

  const TEMPLATES = {
    panel: {
      Padrão: { color: "#00BFFF", title: "Central de Tickets", description: "Precisa de ajuda? Clique no botão abaixo para abrir um ticket.", footer: { text: "Atendimento" } },
      Detalhado: { color: "#5865F2", title: "Central de Atendimento", description: "Escolha uma opção abaixo para abrir seu ticket.\n\nNossa equipe responde em breve.", fields: [{ name: "Como funciona", value: "Clique no botão e responda às perguntas.", inline: false }], footer: { text: "Atendimento" } },
      Simples: { color: "#2ECC71", title: "Tickets", description: "Clique no botão para abrir um ticket." },
    },
    welcome: {
      Padrão: { color: "#00BFFF", title: "Bem-vindo ao seu ticket!", description: "Conte seu problema com detalhes.\n\nAlguém da equipe responde em breve.", footer: { text: "Sistema de Tickets" } },
      Detalhado: { color: "#5865F2", title: "Ticket criado", description: "Olá {user}! Seu ticket foi criado.\n\nDescreva o problema com o máximo de detalhes possível.", fields: [{ name: "Ticket", value: "{ticket}", inline: true }, { name: "Situação", value: "Aguardando resposta", inline: true }], footer: { text: "Nossa equipe responde em breve" } },
      Simples: { color: "#2ECC71", title: "Ticket aberto", description: "{user}, seu ticket {ticket} está pronto!" },
    },
    close: {
      Padrão: { color: "#FF6B6B", title: "Ticket fechado", description: "Seu ticket foi fechado. Se precisar de mais ajuda, abra outro.", footer: { text: "Sistema de Tickets" } },
      Detalhado: { color: "#FF6B6B", title: "Ticket fechado", description: "Este ticket foi fechado por {closer}.\n\nObrigado pelo contato!", fields: [{ name: "Ticket", value: "{ticket}", inline: true }, { name: "Fechado por", value: "{closer}", inline: true }] },
      Agradecimento: { color: "#F1C40F", title: "Obrigado pelo contato!", description: "Seu ticket foi encerrado. Esperamos ter ajudado!\n\nSe precisar de mais algo, abra outro ticket.", footer: { text: "Até a próxima" } },
    },
  };

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(Boolean));
    return node;
  };
  const text = (value) => (typeof value === "string" ? value : "");
  /** Todo dado passa por aqui, então JSON colado com campos faltando não quebra o formulário. */
  const normalize = (raw) => {
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    return {
      color: /^#[0-9a-f]{6}$/i.test(source.color) ? source.color : "#00BFFF",
      title: text(source.title), description: text(source.description), url: text(source.url), image: text(source.image), thumbnail: text(source.thumbnail),
      author: { name: text(source.author?.name), url: text(source.author?.url), icon_url: text(source.author?.icon_url) },
      footer: { text: text(source.footer?.text), icon_url: text(source.footer?.icon_url) },
      fields: (Array.isArray(source.fields) ? source.fields : []).map((field) => ({ name: text(field?.name), value: text(field?.value), inline: Boolean(field?.inline) })),
    };
  };

  /* ---------- Peças do formulário ---------- */
  const input = (label, target, key, onChange, { type = "text", rows, maxLength, placeholder = "", options, hint } = {}) => {
    const id = `ticket-field-${sequence += 1}`;
    const control = options
      ? el("select", { id, className: "k-input form-select" }, ...options.map(([value, title]) => el("option", { value, textContent: title })))
      : el(rows ? "textarea" : "input", { id, className: "k-input", placeholder, ...(rows ? { rows } : { type }), ...(maxLength && { maxLength }) });
    control.value = target[key];
    control.addEventListener("input", () => { target[key] = control.value; onChange(); });
    return el("div", { className: "k-field" }, el("label", { htmlFor: id, textContent: label }), control, hint && el("small", { textContent: hint }));
  };
  const toggle = (title, target, key, onChange) => {
    const control = el("input", { type: "checkbox", checked: target[key] });
    control.setAttribute("role", "switch");
    control.addEventListener("change", () => { target[key] = control.checked; onChange(); });
    return el("label", { className: "k-switch" }, el("span", { className: "k-text" }, el("b", { textContent: title })), control);
  };
  const button = (label, onclick, className = "k-btn") => el("button", { type: "button", className, textContent: label, onclick });
  const grid = (...children) => el("div", { className: "k-grid" }, ...children);
  const group = (title, isOpen, ...children) => el("details", { className: "k-more", open: isOpen }, el("summary", { textContent: title }), el("div", { className: "k-stack is-tight" }, ...children));

  /** Lista em que cada item tem o próprio bloco de campos, com adicionar e remover. */
  const listEditor = (host, items, { create, fields, add, name, max, onChange }) => {
    const render = () => {
      host.replaceChildren(
        ...items.map((item, index) => el("div", { className: "k-block" },
          el("div", { className: "k-head" }, el("h3", { textContent: `${name} ${index + 1}` }), button("Remover", () => { items.splice(index, 1); render(); onChange(); })),
          ...fields(item))),
        items.length < max ? button(add, () => { items.push(create(items.length)); render(); onChange(); }) : el("p", { textContent: `O Discord aceita no máximo ${max}.` }),
      );
    };
    render();
  };

  const embedEditor = (host, embed, templates, onChange) => {
    const load = (value) => { Object.assign(embed, normalize(value)); embedEditor(host, embed, templates, onChange); onChange(); };
    const json = el("textarea", { className: "k-input", rows: 12, spellcheck: false });
    json.setAttribute("aria-label", "Mensagem em JSON");
    const jsonGroup = group("Importar ou copiar em JSON", false, json, el("div", { className: "k-actions" },
      button("Aplicar", () => {
        try { load(JSON.parse(json.value)); showSuccess("Mensagem carregada."); } catch { showError("Esse JSON tem um erro de escrita. Confira vírgulas e aspas."); }
      }),
      button("Copiar", () => navigator.clipboard.writeText(json.value).then(() => showSuccess("Copiado."), () => showError("O navegador não deixou copiar.")))));
    jsonGroup.addEventListener("toggle", () => { if (jsonGroup.open) json.value = JSON.stringify(embed, null, 2); });
    const fieldList = el("div", { className: "k-stack is-tight" });
    listEditor(fieldList, embed.fields, {
      name: "Campo", add: "Adicionar campo", max: 23, onChange,
      create: () => ({ name: "", value: "", inline: false }),
      fields: (field) => [grid(input("Nome", field, "name", onChange, { maxLength: 256 }), input("Texto", field, "value", onChange, { maxLength: 1024 })), toggle("Mostrar ao lado dos outros", field, "inline", onChange)],
    });
    host.replaceChildren(
      el("div", { className: "k-field" }, el("b", { textContent: "Começar de um modelo" }), el("div", { className: "k-actions" }, ...Object.entries(templates).map(([name, value]) => button(name, () => load(value))))),
      input("Título", embed, "title", onChange, { maxLength: 256 }),
      input("Mensagem", embed, "description", onChange, { rows: 6, maxLength: 4096, hint: data.variables }),
      input("Cor", embed, "color", onChange, { type: "color" }),
      group("Imagens e link", Boolean(embed.url || embed.image || embed.thumbnail),
        input("Imagem grande", embed, "image", onChange, { type: "url", placeholder: "https://" }),
        input("Imagem pequena, no canto", embed, "thumbnail", onChange, { type: "url", placeholder: "https://" }),
        input("Link do título", embed, "url", onChange, { type: "url", placeholder: "https://" })),
      group("Autor e rodapé", Boolean(embed.author.name || embed.footer.text),
        input("Nome do autor", embed.author, "name", onChange, { maxLength: 256 }),
        grid(input("Link do autor", embed.author, "url", onChange, { type: "url", placeholder: "https://" }), input("Ícone do autor", embed.author, "icon_url", onChange, { type: "url", placeholder: "https://" })),
        grid(input("Rodapé", embed.footer, "text", onChange, { maxLength: 2048 }), input("Ícone do rodapé", embed.footer, "icon_url", onChange, { type: "url", placeholder: "https://" }))),
      group("Campos", embed.fields.length > 0, fieldList),
      jsonGroup,
    );
  };

  /* ---------- Prévia ---------- */
  const image = (src, className) => (src.startsWith("https://") ? el("img", { src, className, alt: "" }) : null);
  const embedView = (embed) => {
    const view = el("div", { className: "k-embed" },
      image(embed.thumbnail, "is-thumb"),
      embed.author.name && el("small", {}, image(embed.author.icon_url, "is-icon"), embed.author.name),
      embed.title && el("strong", { textContent: embed.title }),
      embed.description && discordText(el("p"), embed.description),
      embed.fields.some(({ name, value }) => name || value) && el("dl", {}, ...embed.fields.filter(({ name, value }) => name || value).map((field) => el("div", { className: field.inline ? "is-inline" : "" }, el("dt", { textContent: field.name }), discordText(el("dd"), field.value)))),
      image(embed.image, "is-image"),
      embed.footer.text && el("small", {}, image(embed.footer.icon_url, "is-icon"), embed.footer.text));
    view.style.setProperty("--embed", embed.color);
    return view;
  };

  const post = async (url, body) => {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" });
    const result = await response.json();
    if (!result.ok) throw new Error(result.message);
    return result;
  };

  const incomplete = (embed) => !embed.title && !embed.description;

  /* ---------- Painel com o botão ---------- */
  const startPanel = (form) => {
    const { panel } = data;
    const embeds = (panel?.embeds?.length ? panel.embeds : [panel ? { title: panel.title, description: panel.description } : TEMPLATES.panel.Padrão]).map(normalize);
    const buttons = (panel?.buttons?.length ? panel.buttons : [{ label: panel?.buttonLabel || "Abrir ticket" }])
      .map(({ label, style, emoji, customId }) => ({ label: text(label), style: String(style || "PRIMARY").toUpperCase(), emoji: text(emoji), ...(customId && { customId }) }));
    const questions = (panel?.questions || []).map((question) => ({ ...question, label: text(question.label), placeholder: text(question.placeholder), type: question.type === "textarea" ? "textarea" : "text", required: question.required !== false }));
    let current = 0;

    const draw = () => preview.replaceChildren(...embeds.map(embedView),
      buttons.length ? el("div", { className: "k-discord-buttons" }, ...buttons.map(({ label, style, emoji }) => el("span", { className: `is-${style.toLowerCase()}`, textContent: `${emoji} ${label}`.trim() || "Botão" }))) : "");

    const tabs = document.getElementById("embed-tabs");
    const editor = document.getElementById("embed-editor");
    const drawEmbeds = () => {
      current = Math.min(current, embeds.length - 1);
      tabs.replaceChildren(...[
        ...(embeds.length > 1 ? embeds.map((_, index) => {
          const tab = button(`Bloco ${index + 1}`, () => { current = index; drawEmbeds(); }, "");
          tab.setAttribute("aria-pressed", String(index === current));
          return tab;
        }) : []),
        embeds.length < 10 && button("Adicionar bloco", () => { embeds.push(normalize({ title: `Bloco ${embeds.length + 1}` })); current = embeds.length - 1; drawEmbeds(); }, ""),
        embeds.length > 1 && button("Remover este", () => { embeds.splice(current, 1); drawEmbeds(); }, ""),
      ].filter(Boolean));
      embedEditor(editor, embeds[current], TEMPLATES.panel, draw);
      draw();
    };
    drawEmbeds();

    listEditor(document.getElementById("button-editor"), buttons, {
      name: "Botão", add: "Adicionar botão", max: 5, onChange: draw,
      create: () => ({ label: "Abrir ticket", style: "PRIMARY", emoji: "" }),
      fields: (item) => [
        input("Texto", item, "label", draw, { maxLength: 80 }),
        grid(input("Cor", item, "style", draw, { options: [["PRIMARY", "Azul"], ["SECONDARY", "Cinza"], ["SUCCESS", "Verde"], ["DANGER", "Vermelho"]] }), input("Emoji (opcional)", item, "emoji", draw, { hint: "Um emoji do Discord, como <:nome:123>, também funciona." })),
      ],
    });

    const nothing = () => {};
    listEditor(document.getElementById("question-editor"), questions, {
      name: "Pergunta", add: "Adicionar pergunta", max: 5, onChange: nothing,
      // A resposta da pergunta "reason" vira o motivo do ticket na lista do painel.
      create: (count) => ({ id: count ? `question_${Date.now()}` : "reason", label: count ? "" : "Qual é o motivo do ticket?", placeholder: "", type: "text", required: true }),
      fields: (item) => [
        input("Pergunta", item, "label", nothing, { maxLength: 45 }),
        grid(input("Exemplo de resposta", item, "placeholder", nothing, { maxLength: 100 }), input("Tamanho da resposta", item, "type", nothing, { options: [["text", "Uma linha"], ["textarea", "Várias linhas"]] })),
        toggle("Resposta obrigatória", item, "required", nothing),
      ],
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = (name) => form.elements[name];
      // Cada problema abre a aba em que ele se resolve.
      const problem = [
        [!value("channelId").value, "canal", "Escolha o canal do painel."],
        [value("useCategory").checked && !value("categoryId").value, "canal", "Escolha a categoria ou desligue essa opção."],
        [embeds.some(incomplete), "mensagem", "Cada bloco precisa de um título ou de uma mensagem."],
        [!buttons.length, "botoes", "O painel precisa de pelo menos um botão."],
        [buttons.some(({ label }) => !label.trim()), "botoes", "Escreva o texto de cada botão."],
        [questions.some(({ label }) => !label.trim()), "perguntas", "Escreva o texto de cada pergunta."],
      ].find(([failed]) => failed);
      if (problem) { location.hash = problem[1]; showError(problem[2]); return; }
      const log = (kind) => ({
        enabled: value(`${kind}Enabled`).checked, type: value(`${kind}Type`).value,
        channelId: value(`${kind}ChannelId`).value, webhookUrl: value(`${kind}Webhook`).value.trim(), message: text(panel?.logs?.[kind]?.message),
      });
      const send = form.querySelector('[type="submit"]');
      send.disabled = true;
      try {
        const result = await post(data.url, {
          ...(panel && { panelId: panel.id }), channelId: value("channelId").value, categoryEnabled: value("useCategory").checked, categoryId: value("useCategory").checked ? value("categoryId").value : null,
          logs: { open: log("open"), close: log("close") }, embeds, buttons, questions,
        });
        location.assign(`${data.back}?success=${encodeURIComponent(result.message)}`);
      } catch (error) {
        send.disabled = false;
        showError(error.message || "Não foi possível falar com o servidor. Tente de novo.");
      }
    });
  };

  /* ---------- Mensagens de abertura e fechamento ---------- */
  const startMessages = (form) => {
    const saved = (value, fallback) => normalize(value && Object.keys(value).length ? value : fallback);
    const messages = { welcome: saved(data.welcome, TEMPLATES.welcome.Padrão), close: saved(data.close, TEMPLATES.close.Padrão) };
    const draw = () => preview.replaceChildren(embedView(messages[location.hash === "#close" ? "close" : "welcome"]));
    for (const type of ["welcome", "close"]) embedEditor(document.getElementById(`${type}-editor`), messages[type], TEMPLATES[type], draw);
    addEventListener("hashchange", draw);
    draw();
    form.addEventListener("submit", (event) => {
      const empty = Object.keys(messages).find((type) => incomplete(messages[type]));
      if (empty) { event.preventDefault(); location.hash = empty; showError("A mensagem precisa de um título ou de um texto."); return; }
      form.elements.welcomeEmbed.value = JSON.stringify(messages.welcome);
      form.elements.closeEmbed.value = JSON.stringify(messages.close);
    });
  };

  const panelForm = document.getElementById("panel-form");
  if (panelForm) startPanel(panelForm);
  else startMessages(document.getElementById("message-form"));
})();
