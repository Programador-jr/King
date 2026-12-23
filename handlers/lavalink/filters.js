/** Volume padrao, filtros e equalizador. */
module.exports = (Base) => class LavalinkFilters extends Base {
    getGuildPlaybackDefaults(guildId) {
        const fallback = {
            defaultvolume: 50,
            defaultautoplay: false,
            defaultfilters: [],
        };

        if (!this.client?.settings) return fallback;

        try {
            this.client.settings.ensure(guildId, fallback);
            const stored = this.client.settings.get(guildId) || {};
            return {
                defaultvolume: Number(stored.defaultvolume),
                defaultautoplay: Boolean(stored.defaultautoplay),
                defaultfilters: Array.isArray(stored.defaultfilters) ? stored.defaultfilters : fallback.defaultfilters,
            };
        } catch {
            return fallback;
        }
    }

    getSanitizedVolume(value) {
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) return 50;
        return Math.max(1, Math.min(150, Math.round(parsed)));
    }

    getFilterSet(guildId) {
        if (!this.filterState.has(guildId)) {
            const seeded = new Set();
            try {
                const defaults = this.getGuildPlaybackDefaults(guildId).defaultfilters;
                const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
                for (const filterName of this.normalizeFilterCombination(defaults)) {
                    if (filterName === "clear" || !configuredFilters.has(filterName)) continue;
                    seeded.add(filterName);
                }
            } catch {
                // ignore and fallback to empty set
            }
            this.filterState.set(guildId, seeded);
        }
        return this.filterState.get(guildId);
    }

    normalizeFilters(value) {
        const list = Array.isArray(value) ? value : [value];
        return list
            .flat(2)
            .filter(Boolean)
            .map((entry) => String(entry).trim().toLowerCase())
            .filter(Boolean);
    }

    normalizeFilterCombination(filters) {
        const exclusiveModes = new Set(["customspeed", "nightcore", "vaporwave", "8d", "surrounding", "pulsator"]);
        const normalized = this.normalizeFilters(filters);
        const lastModeIndex = normalized.reduce(
            (lastIndex, name, index) => exclusiveModes.has(name) ? index : lastIndex,
            -1,
        );
        return normalized.filter((name, index) => !exclusiveModes.has(name) || index === lastModeIndex);
    }

    getCustomFilterDefinition(filterName) {
        const key = String(filterName || "").trim().toLowerCase();
        if (!key) return "";
        const customFilters = this.client?.distube?.customFilters || {};
        const legacyFilters = this.client?.distube?.filters || {};
        const value = customFilters[key] ?? legacyFilters[key] ?? "";
        return String(value || "");
    }

    parseNumericInDefinition(definition, matcher) {
        const source = String(definition || "");
        const match = source.match(matcher);
        if (!match) return null;
        const value = Number(match[1]);
        return Number.isFinite(value) ? value : null;
    }

    getBassLevelFromFilter(filterName) {
        const name = String(filterName || "").toLowerCase();
        const numbered = name.match(/^bassboost(\d{1,2})$/);
        if (numbered) {
            const parsed = Number(numbered[1]);
            if (Number.isFinite(parsed)) return Math.max(0, Math.min(20, parsed));
        }

        if (name === "lightbass") return 8;
        if (name === "heavybass") return 20;
        if (name === "bassboost") return 15;
        if (name === "purebass") return 20;
        if (name === "subboost") return 10;
        if (name === "earrape") return 20;

        const fromDefinition = this.parseNumericInDefinition(
            this.getCustomFilterDefinition(name),
            /bass=g=([-+]?\d+(\.\d+)?)/i,
        );
        if (fromDefinition === null) return null;
        return Math.max(0, Math.min(20, fromDefinition));
    }

    getTrebleLevelFromFilter(filterName) {
        const name = String(filterName || "").toLowerCase();
        if (name === "treble") return 5;
        const fromDefinition = this.parseNumericInDefinition(
            this.getCustomFilterDefinition(name),
            /treble=g=([-+]?\d+(\.\d+)?)/i,
        );
        if (fromDefinition === null) return null;
        return Math.max(-20, Math.min(20, fromDefinition));
    }

    getSpeedLevelFromFilter(filterName) {
        const name = String(filterName || "").toLowerCase();
        if (name !== "customspeed") return null;
        const fromDefinition = this.parseNumericInDefinition(
            this.getCustomFilterDefinition(name),
            /atempo=([-+]?\d+(\.\d+)?)/i,
        );
        if (fromDefinition === null || fromDefinition <= 0) return null;
        return Math.max(0.25, Math.min(3, fromDefinition));
    }

    buildEqualizerFromFilters(activeFilters) {
        const bands = Array.from({ length: 15 }, (_, band) => ({ band, gain: 0 }));
        const clampGain = (value) => Math.max(-0.25, Math.min(1, value));
        const addGain = (band, gain) => {
            if (!Number.isInteger(band) || band < 0 || band > 14) return;
            bands[band].gain = clampGain(bands[band].gain + gain);
        };

        for (const filterName of activeFilters) {
            const bass = this.getBassLevelFromFilter(filterName);
            if (bass !== null) {
                const strength = Math.max(0, Math.min(1, bass / 20));
                addGain(0, 0.6 * strength);
                addGain(1, 0.5 * strength);
                addGain(2, 0.35 * strength);
                addGain(3, 0.18 * strength);
            }

            const treble = this.getTrebleLevelFromFilter(filterName);
            if (treble !== null) {
                const strength = treble / 20;
                addGain(10, 0.12 * strength);
                addGain(11, 0.2 * strength);
                addGain(12, 0.28 * strength);
                addGain(13, 0.3 * strength);
                addGain(14, 0.24 * strength);
            }
        }

        return bands.filter((entry) => Math.abs(entry.gain) >= 0.01);
    }

    async applyFilterState(guildId) {
        const player = this.getPlayer(guildId);
        if (!player?.filterManager) return;

        const filterSet = this.getFilterSet(guildId);
        const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
        for (const filterName of filterSet) {
            if (filterName === "clear" || !configuredFilters.has(filterName)) filterSet.delete(filterName);
        }
        const compatibleFilters = this.normalizeFilterCombination([...filterSet]);
        filterSet.clear();
        for (const filterName of compatibleFilters) filterSet.add(filterName);
        const activeFilters = [...filterSet];
        const activeSet = new Set(activeFilters);
        const fm = player.filterManager;
        const failures = [];

        const safeApply = async (label, executor) => {
            try {
                await executor();
            } catch (error) {
                this.log("warn", `Falha ao aplicar filtro "${label}".`, error);
                failures.push(label);
            }
        };

        await safeApply("reset", () => fm.resetFilters());

        if (activeSet.has("nightcore")) {
            await safeApply("nightcore", () => fm.toggleNightcore());
        } else if (activeSet.has("vaporwave")) {
            await safeApply("vaporwave", () => fm.toggleVaporwave());
        }
        if (activeSet.has("karaoke")) {
            await safeApply("karaoke", () => fm.toggleKaraoke());
        }
        if (activeSet.has("vibrato")) {
            await safeApply("vibrato", () => fm.toggleVibrato());
        }
        if (activeSet.has("tremolo")) {
            await safeApply("tremolo", () => fm.toggleTremolo());
        }
        if (activeSet.has("8d")) {
            await safeApply("8d", () => fm.toggleRotation(0.08));
        } else if (activeSet.has("pulsator")) {
            await safeApply("pulsator", () => fm.toggleRotation(1));
        } else if (activeSet.has("surrounding")) {
            await safeApply("surrounding", () => fm.toggleRotation(0.2));
        }

        const customSpeed = this.getSpeedLevelFromFilter("customspeed");
        if (activeSet.has("customspeed") && customSpeed && customSpeed !== 1) {
            await safeApply("customspeed", () => fm.setSpeed(customSpeed));
        }

        const equalizer = this.buildEqualizerFromFilters(activeFilters);
        if (equalizer.length > 0) {
            await safeApply("equalizer", () => fm.setEQ(equalizer));
        }

        if (activeSet.has("earrape")) {
            await safeApply("earrape", () => fm.setVolume(1.35));
        }

        if (failures.length) {
            throw new Error(`Falha ao aplicar: ${[...new Set(failures)].join(", ")}.`);
        }
    }

    createFiltersFacade(player) {
        const guildId = player.guildId;
        const getNames = () => [...this.getFilterSet(guildId)];
        const updateFilters = async (mutate) => {
            const set = this.getFilterSet(guildId);
            const previous = [...set];
            mutate(set);
            try {
                await this.applyFilterState(guildId);
            } catch (error) {
                set.clear();
                for (const name of previous) set.add(name);
                await this.applyFilterState(guildId).catch(() => {});
                throw error;
            }
            return getNames();
        };

        return {
            get names() {
                return getNames();
            },
            get collection() {
                return new Map(getNames().map((name) => [name, true]));
            },
            has: (name) => this.getFilterSet(guildId).has(String(name || "").toLowerCase()),
            set: async (filters) => updateFilters((set) => {
                set.clear();
                const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
                const normalized = this.normalizeFilterCombination(filters)
                    .filter((filterName) => filterName !== "clear" && configuredFilters.has(filterName));
                for (const filterName of normalized) {
                    set.add(filterName);
                }
            }),
            add: async (filters) => {
                const normalized = this.normalizeFilters(filters);
                return updateFilters((set) => {
                    if (normalized.includes("clear")) {
                        set.clear();
                        return;
                    }
                    const configuredFilters = new Set(Object.keys(this.client?.distube?.customFilters || {}));
                    const supported = this.normalizeFilterCombination([...set, ...normalized])
                        .filter((filterName) => filterName !== "clear" && configuredFilters.has(filterName));
                    set.clear();
                    for (const filterName of supported) set.add(filterName);
                });
            },
            remove: async (filters) => updateFilters((set) => {
                for (const filterName of this.normalizeFilters(filters)) {
                    set.delete(filterName);
                }
            }),
            clear: async () => updateFilters((set) => set.clear()),
        };
    }
};
