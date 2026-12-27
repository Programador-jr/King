/* Comportamento comum das páginas do painel: seções por endereço, listas com busca, campos que dependem de outros e aviso de alterações. */
(() => {
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  const plain = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  /* ---------- Seções da mesma página, escolhidas pelo # do endereço ---------- */
  const panels = all("[data-panel]");
  const showPanel = () => {
    const current = panels.find(({ dataset }) => dataset.panel === location.hash.slice(1)) || panels[0];
    panels.forEach((panel) => { panel.hidden = panel !== current; });
    all(".k-side-links a, .k-tabs a[href^='#']").forEach((link) => {
      if (link.pathname !== location.pathname || !link.hash) return;
      const active = link.hash === `#${current.dataset.panel}`;
      link.toggleAttribute("aria-current", active);
      if (active) link.scrollIntoView({ block: "nearest", inline: "center" });
    });
    // A barra de salvar só faz sentido nas seções que estão dentro do formulário.
    all("[data-dirty-form] .k-save").forEach((bar) => { bar.hidden = !bar.closest("form").contains(current); });
  };
  if (panels.length) {
    // As seções usam data-panel em vez de id: com um id, o navegador rolaria até elas e esconderia o título.
    addEventListener("hashchange", () => { showPanel(); scrollTo(0, 0); });
    showPanel();
  }

  /* ---------- Listas com busca e filtro ---------- */
  all("[data-filter-list]").forEach((list) => {
    const search = list.querySelector("[data-filter-text]");
    const buttons = all("[data-filter]", list);
    const items = all("[data-search]", list);
    const empty = list.querySelector("[data-filter-empty]");
    const apply = () => {
      const query = plain(search?.value.trim());
      const group = buttons.find((button) => button.getAttribute("aria-pressed") === "true")?.dataset.filter || "";
      items.forEach((item) => {
        item.hidden = !plain(item.dataset.search).includes(query) || Boolean(group && item.dataset.group !== group);
      });
      all("[data-filter-section]", list).forEach((section) => { section.hidden = !section.querySelector("[data-search]:not([hidden])"); });
      if (empty) empty.hidden = items.some((item) => !item.hidden);
    };
    search?.addEventListener("input", apply);
    buttons.forEach((button) => button.addEventListener("click", () => {
      buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
      apply();
    }));
  });

  /* ---------- Categorias que trocam a lista ao lado (página de comandos) ---------- */
  all("[data-picker]").forEach((picker) => {
    const picks = all("[data-pick]", picker);
    picks.forEach((pick) => pick.addEventListener("click", () => {
      picks.forEach((other) => {
        other.setAttribute("aria-pressed", String(other === pick));
        document.getElementById(other.dataset.pick).hidden = other !== pick;
      });
      // No celular a lista fica embaixo das categorias, fora da tela.
      if (matchMedia("(max-width: 760px)").matches) document.getElementById(pick.dataset.pick).parentElement.scrollIntoView({ behavior: "smooth" });
    }));
  });

  /* ---------- Campos que só aparecem quando outro está ligado: "campo", "campo=valor" ou "campo=valor|outro" ---------- */
  const dependents = all("[data-show-when]");
  const applyDependents = () => dependents.forEach((node) => {
    const [name, value] = node.dataset.showWhen.split("=");
    const field = document.querySelector(`[name="${name}"]`);
    node.hidden = value === undefined ? !field?.checked : !value.split("|").includes(field?.value);
  });
  if (dependents.length) {
    document.addEventListener("change", applyDependents);
    applyDependents();
  }

  /* ---------- Copiar ---------- */
  document.addEventListener("click", (event) => {
    const text = event.target.closest("[data-copy]")?.dataset.copy;
    if (text) navigator.clipboard.writeText(text).then(() => showSuccess("Copiado", text), () => showError("O navegador não deixou copiar."));
  });

  /* ---------- Alterações não salvas ---------- */
  all("[data-dirty-form]").forEach((form) => {
    const read = () => new URLSearchParams(new FormData(form)).toString();
    const saved = read();
    let sending = false;
    const isDirty = () => read() !== saved;
    const update = () => all("[data-dirty]", form).forEach((note) => { note.hidden = !isDirty(); });
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    form.addEventListener("submit", () => {
      sending = true;
      // O # acompanha o redirecionamento, então a pessoa volta para a mesma seção.
      form.action = form.getAttribute("action").split("#")[0] + location.hash;
    });
    addEventListener("beforeunload", (event) => { if (!sending && isDirty()) event.preventDefault(); });
  });

  /* ---------- Prévias ---------- */
  /** Escreve o texto com o **negrito** do Discord, sem interpretar HTML. */
  window.discordText = (node, value) => {
    node.replaceChildren(...value.split(/\*\*(.+?)\*\*/gs).map((part, index) => (index % 2 ? Object.assign(document.createElement("b"), { textContent: part }) : part)));
    return node;
  };
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (match, key) => values[key] ?? match);
  const field = (name) => document.querySelector(`[name="${name}"]`);

  const welcome = document.getElementById("welcome-preview");
  if (welcome) {
    const { server, count, name } = welcome.dataset;
    const embed = welcome.querySelector(".k-embed");
    const render = () => {
      const values = { user: `@${name}`, username: name, server, count };
      embed.style.setProperty("--embed", field("welcomeColor").value);
      embed.querySelector("strong").textContent = fill(field("welcomeTitle").value, values);
      discordText(embed.querySelector("p"), fill(field("welcomeMessage").value, values));
    };
    document.addEventListener("input", render);
    render();
  }

  const log = document.getElementById("log-preview");
  if (log) {
    const render = () => {
      log.textContent = fill(field("automodLogMessage").value, { user: "@Ana", type: "Links", reason: "Link para outro site", guild: log.dataset.guild, channel: "#geral" });
    };
    document.addEventListener("input", render);
    render();
  }
})();
