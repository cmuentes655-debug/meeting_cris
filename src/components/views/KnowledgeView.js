import { html, css, LitElement } from '../../assets/lit-core-2.7.4.min.js';
import { unifiedPageStyles } from './sharedPageStyles.js';

const PACK_TYPE_OPTIONS = [
    { value: 'resume', label: 'Resume / CV' },
    { value: 'job_description', label: 'Job description' },
    { value: 'portfolio', label: 'Portfolio' },
    { value: 'pricing', label: 'Pricing' },
    { value: 'case_study', label: 'Case study' },
    { value: 'proposal', label: 'Proposal' },
    { value: 'notes', label: 'Notes' },
    { value: 'custom', label: 'Custom' },
];

function makeId() {
    return `pack_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function emptyPack() {
    return { id: makeId(), name: '', type: 'resume', content: '', enabled: true, priority: 0 };
}

export class KnowledgeView extends LitElement {
    static styles = [
        unifiedPageStyles,
        css`
            .pack-card {
                border: 1px solid var(--border);
                border-radius: var(--radius-md);
                background: var(--bg-surface);
                padding: var(--space-md);
                display: flex;
                flex-direction: column;
                gap: var(--space-sm);
            }

            .pack-header {
                display: flex;
                align-items: center;
                gap: var(--space-sm);
            }

            .pack-header .control {
                flex: 1;
            }

            .pack-header select.control {
                flex: 0 0 160px;
            }

            .pack-toggle {
                display: flex;
                align-items: center;
                gap: 6px;
                color: var(--text-secondary);
                font-size: var(--font-size-xs);
                white-space: nowrap;
            }

            .pack-toggle input {
                accent-color: var(--accent);
                cursor: pointer;
            }

            .pack-footer {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: var(--space-sm);
            }

            .pack-priority {
                display: flex;
                align-items: center;
                gap: 6px;
                color: var(--text-muted);
                font-size: var(--font-size-xs);
            }

            .pack-priority input {
                width: 70px;
            }

            .danger-button {
                border: 1px solid var(--danger);
                color: var(--danger);
                background: transparent;
                border-radius: var(--radius-sm);
                padding: 6px 10px;
                font-size: var(--font-size-xs);
                cursor: pointer;
            }

            .danger-button:hover {
                background: rgba(241, 76, 76, 0.11);
            }

            .add-button {
                align-self: flex-start;
                border: 1px solid var(--border);
                color: var(--text-primary);
                background: var(--bg-elevated);
                border-radius: var(--radius-sm);
                padding: 8px 12px;
                font-size: var(--font-size-sm);
                cursor: pointer;
            }

            .add-button:hover {
                border-color: var(--accent);
            }

            .empty-state {
                color: var(--text-muted);
                font-size: var(--font-size-sm);
                padding: var(--space-md);
                text-align: center;
            }
        `,
    ];

    static properties = {
        _packs: { state: true },
        _loaded: { state: true },
    };

    constructor() {
        super();
        this._packs = [];
        this._loaded = false;
        this._loadFromStorage();
    }

    async _loadFromStorage() {
        try {
            const data = await cheatingDaddy.storage.getKnowledgePacks();
            this._packs = Array.isArray(data?.packs) ? data.packs : [];
        } catch (error) {
            console.error('Error loading knowledge packs:', error);
            this._packs = [];
        } finally {
            this._loaded = true;
            this.requestUpdate();
        }
    }

    async _persist() {
        try {
            await cheatingDaddy.storage.setKnowledgePacks({ packs: this._packs });
        } catch (error) {
            console.error('Error saving knowledge packs:', error);
        }
    }

    _updatePack(id, patch) {
        this._packs = this._packs.map(pack => (pack.id === id ? { ...pack, ...patch } : pack));
        this.requestUpdate();
        this._persist();
    }

    _addPack() {
        this._packs = [...this._packs, emptyPack()];
        this.requestUpdate();
        this._persist();
    }

    _removePack(id) {
        this._packs = this._packs.filter(pack => pack.id !== id);
        this.requestUpdate();
        this._persist();
    }

    renderPack(pack) {
        return html`
            <div class="pack-card">
                <div class="pack-header">
                    <input
                        class="control"
                        type="text"
                        placeholder="Document name"
                        .value=${pack.name || ''}
                        @input=${e => this._updatePack(pack.id, { name: e.target.value })}
                    />
                    <select class="control" .value=${pack.type} @change=${e => this._updatePack(pack.id, { type: e.target.value })}>
                        ${PACK_TYPE_OPTIONS.map(option => html`<option value=${option.value}>${option.label}</option>`)}
                    </select>
                    <label class="pack-toggle">
                        <input
                            type="checkbox"
                            .checked=${pack.enabled !== false}
                            @change=${e => this._updatePack(pack.id, { enabled: e.target.checked })}
                        />
                        Enabled
                    </label>
                </div>
                <textarea
                    class="control"
                    placeholder="Paste the document content here..."
                    .value=${pack.content || ''}
                    @input=${e => this._updatePack(pack.id, { content: e.target.value })}
                ></textarea>
                <div class="pack-footer">
                    <label class="pack-priority">
                        Priority
                        <input
                            class="control"
                            type="number"
                            .value=${String(pack.priority ?? 0)}
                            @input=${e => this._updatePack(pack.id, { priority: Number(e.target.value) || 0 })}
                        />
                    </label>
                    <button class="danger-button" @click=${() => this._removePack(pack.id)}>Delete</button>
                </div>
            </div>
        `;
    }

    render() {
        return html`
            <div class="unified-page">
                <div class="unified-wrap">
                    <div>
                        <div class="page-title">Knowledge Packs</div>
                        <div class="page-subtitle">
                            Documents attached to every session: resume, job description, pricing, case studies. Higher priority is sent first.
                        </div>
                    </div>

                    <section class="surface">
                        <div class="form-grid">
                            ${this._loaded && this._packs.length === 0
                                ? html`<div class="empty-state">No documents yet. Add one to give the assistant real context.</div>`
                                : ''}
                            ${this._packs.map(pack => this.renderPack(pack))}
                            <button class="add-button" @click=${this._addPack}>+ Add document</button>
                        </div>
                    </section>
                </div>
            </div>
        `;
    }
}

customElements.define('knowledge-view', KnowledgeView);
