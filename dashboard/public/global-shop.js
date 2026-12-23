/** Configuração da loja global: busca, filtros e a janela única de criar e editar. */
(() => {
  const { types, rarities, maxAmounts, items, base } = JSON.parse(document.getElementById("gs-data").textContent);
  const dialog = document.querySelector(".gs-dialog");
  const form = dialog.querySelector("form");
  const field = (name) => form.elements[name];
  const find = (selector) => dialog.querySelector(selector);
  const digits = (text) => Number(String(text).replace(/\D/g, ""));
  const group = (value) => (value ?? "" ) === "" ? "" : Number(value).toLocaleString("pt-BR");
  const urlInput = find("#gs-url");
  const deleteButton = find("[data-delete]");
  let editing = null;
  let busy = false;

  /* Lista */
  const search = document.getElementById("gs-search");
  const filters = [...document.querySelectorAll("[data-filter]")];
  let filter = "";
  function applyFilter() {
    const text = search.value.trim().toLowerCase();
    let shown = 0;
    for (const card of document.querySelectorAll(".gs-grid > li")) {
      card.hidden = Boolean((filter && card.dataset.type !== filter) || !card.dataset.search.includes(text));
      if (!card.hidden) shown += 1;
    }
    document.querySelector(".gs-empty").hidden = shown > 0;
  }
  search.addEventListener("input", applyFilter);
  for (const button of filters) button.addEventListener("click", () => {
    filter = button.dataset.filter;
    filters.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
    applyFilter();
  });

  /* Janela */
  const currentType = () => types.find(({ id }) => id === field("type").value);

  function showType() {
    const { id, kind } = currentType();
    field("kind").value = kind;
    for (const part of dialog.querySelectorAll("[data-for]")) part.hidden = !part.dataset.for.split(" ").includes(id);
    // Uma arte de moldura não vale para um banner comum, e o contrário também.
    const image = form.querySelector('[name="image"]:checked');
    if (image?.closest("label").hidden) image.checked = false;
    const max = maxAmounts[kind];
    if (max) {
      field("amount").dataset.max = max;
      find("[data-amount-hint]").textContent = `De 1 a ${max}.`;
    }
    showPreview();
  }

  function showPreview() {
    const { id, icon } = currentType();
    const emoji = /^<a?:\w{2,32}:(\d{17,20})>$/.exec(field("emoji").value.trim())?.[1];
    const url = urlInput.value.trim();
    const art = id === "badge"
      ? (emoji ? `https://cdn.discordapp.com/emojis/${emoji}.webp?size=128` : form.querySelector('[name="icon"]:checked + span img')?.src)
      : id === "frame" || id === "banner" ? form.querySelector('[name="image"]:checked')?.value || (/^https:\/\/.{4,}/.test(url) ? url : "") : "";
    const price = digits(field("price").value);
    const tier = rarities.find((item) => item.id === field("rarity").value) || rarities.find((item) => price >= item.from);
    const preview = find(".gs-preview");
    preview.className = `gs-preview profile-rarity is-${tier.id}`;
    find(".gs-preview .gs-art").className = `gs-art is-${id}`;
    const image = find(".gs-preview img");
    image.hidden = !art;
    if (art && image.getAttribute("src") !== art) image.src = art;
    const symbol = find(".gs-preview .gs-art i");
    symbol.className = `fas fa-${icon}`;
    symbol.hidden = Boolean(art);
    const texts = { name: field("name").value || "Nome do item", tier: tier.label, description: field("description").value, price: group(price) || "0" };
    for (const [name, text] of Object.entries(texts)) find(`[data-preview="${name}"]`).textContent = text;
  }

  function showError(message, target) {
    const box = find("[data-error]");
    box.hidden = !message;
    box.textContent = message || "";
    if (!message) return;
    if (target) target.closest("details")?.setAttribute("open", "");
    (target || box).scrollIntoView({ block: "center" });
    target?.focus();
  }

  function setSure(sure) {
    deleteButton.classList.toggle("btn-modern-danger", sure);
    deleteButton.classList.toggle("btn-modern-secondary", !sure);
    deleteButton.querySelector("span").textContent = sure ? "Clique de novo para remover" : "Remover";
  }

  function open(item) {
    editing = item;
    form.reset();
    showError("");
    setSure(false);
    deleteButton.hidden = !item;
    // O tipo não muda depois de criado: quem já comprou depende dele.
    find("[data-types-row]").hidden = Boolean(item);
    find("#gs-title").textContent = item ? `Editar ${item.name}` : "Novo item";
    find("[data-submit]").textContent = item ? "Salvar" : "Adicionar à loja";
    field("type").value = item?.type || (filter || "frame");
    for (const name of ["name", "description", "emoji"]) field(name).value = item?.[name] || "";
    for (const name of ["price", "stock"]) field(name).value = group(item?.[name]);
    field("amount").value = item?.amount || 1;
    // O navegador não marca um rádio de valor vazio por .value.
    find(`[name="rarity"][value="${item?.rarity || ""}"]`).checked = true;
    field("icon").value = item?.icon || "";
    field("image").value = item?.image || "";
    urlInput.value = item?.image?.startsWith("https:") ? item.image : "";
    find(".gs-more").open = Boolean(item && (item.stock !== null || item.emoji));
    for (const input of form.querySelectorAll("[data-number]")) input.setCustomValidity("");
    showType();
    dialog.showModal();
    find(".gs-body").scrollTop = 0;
  }

  /** Primeiro problema do formulário, com o campo onde ele está. */
  function findProblem() {
    const { id } = currentType();
    if (id === "badge" && !field("icon").value) return ["Escolha a arte do emblema.", form.querySelector('[name="icon"]')];
    if (id === "frame" && !field("image").value) return ["Escolha a arte da moldura.", form.querySelector('[data-for="frame"] [name="image"]')];
    if (id === "banner" && !field("image").value && !/^https:\/\/.{4,}/.test(urlInput.value.trim())) return ["Escolha uma arte ou cole um endereço que comece com https.", urlInput];
    if (!field("name").value.trim()) return ["Dê um nome ao item.", field("name")];
    if (!digits(field("price").value)) return ["Informe o preço do item.", field("price")];
    for (const input of form.querySelectorAll("[data-number]")) {
      if (input.validationMessage && !input.closest("[hidden]")) return [input.validationMessage, input];
    }
    if (!field("amount").closest("[hidden]") && !digits(field("amount").value)) return ["Informe a quantidade por compra.", field("amount")];
    return null;
  }

  /** Envia sem sair da janela: se o servidor recusar, o que foi preenchido continua aqui. */
  async function send(path, body) {
    if (busy) return;
    busy = true;
    const buttons = form.querySelectorAll("footer button");
    buttons.forEach((button) => { button.disabled = true; });
    try {
      const response = await fetch(path, { method: "POST", body });
      const result = new URL(response.url);
      const error = result.searchParams.get("error");
      if (response.ok && result.searchParams.has("saved")) return location.assign(result.href);
      showError(error || "Não foi possível salvar. Recarregue a página e tente de novo.");
    } catch {
      showError("Sem conexão com o painel. Tente de novo.");
    }
    busy = false;
    buttons.forEach((button) => { button.disabled = false; });
    return undefined;
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const problem = findProblem();
    if (problem) return showError(...problem);
    showError("");
    const body = new URLSearchParams(new FormData(form));
    body.delete("type");
    if (currentType().id === "banner" && !field("image").value) body.set("image", urlInput.value.trim());
    return send(editing ? `${base}/items/${editing.number}` : `${base}/items`, body);
  });

  // O segundo clique confirma: a janela de aviso do painel ficaria atrás desta.
  deleteButton.addEventListener("click", () => {
    if (!deleteButton.classList.contains("btn-modern-danger")) return setSure(true);
    return send(`${base}/items/${editing.number}/delete`, new URLSearchParams({ _csrf: field("_csrf").value }));
  });

  form.addEventListener("input", ({ target }) => {
    if (target === urlInput && urlInput.value) form.querySelectorAll('[name="image"]:checked').forEach((image) => { image.checked = false; });
    if (target.name === "image") urlInput.value = "";
    if (target.name === "type") showType();
    else showPreview();
  });
  dialog.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));
  document.querySelector("[data-new]").addEventListener("click", () => open(null));
  document.querySelector(".gs-grid").addEventListener("click", (event) => {
    const number = event.target.closest("[data-edit]")?.dataset.edit;
    if (number) open(items.find((item) => item.number === Number(number)));
  });
})();
