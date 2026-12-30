// admin.js
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);
const CATS = ['PEB I', 'PEB II', 'PEB III'];
const VINCULOS = { efetivo: 'Professor Efetivo', contratado: 'Professor Contratado', gestor: 'Gestor' };
const CARGOS = ['Diretor Administrativo', 'Vice Diretor', 'Diretor Pedagógico', 'Mediador', 'Outro'];
const vincLabel = (p) => p.tipo_vinculo === 'gestor'
    ? `Gestor (${(p.cargo_gestor || 'sem tipo').replace('Diretor ', '')})` : VINCULOS[p.tipo_vinculo];
window.toggleCargo = (px) => {
    const g = $(px + 'Tipo').value === 'gestor';
    $(px + 'CargoBox').style.display = g ? 'block' : 'none';
    $(px + 'DiscBox').style.display = g ? 'none' : 'block';
};

// Carrega cadastros + vínculos em consultas separadas (mostra o erro real se algo falhar)
async function carregarProfs(tipos, incluirInativos = false) {
    const db = window.supabase;
    let qp = db.from('professores').select('*').in('tipo_vinculo', tipos);
    if (!incluirInativos) qp = qp.eq('ativo', true);
    const { data: profs, error } = await qp.order('nome');
    if (error) { mostrarToast('Erro ao carregar cadastros: ' + error.message, 'error'); return []; }
    const ids = profs.map(p => p.id);
    const rel = async (tabela, cols) => {
        if (!ids.length) return [];
        const r = await db.from(tabela).select(cols).in('professor_id', ids);
        if (r.error) { mostrarToast(`Erro em ${tabela}: ${r.error.message}. Verifique se o migracao_4.sql foi executado.`, 'error'); return []; }
        return r.data || [];
    };
    const [cats, escs, discs] = await Promise.all([
        rel('professor_categorias', 'professor_id, categoria, classificacao'),
        rel('professor_escolas', 'professor_id, escola_id, sede'),
        rel('professor_disciplinas', 'professor_id, disciplina_id')]);
    return profs.map(p => ({
        ...p,
        professor_categorias: cats.filter(c => c.professor_id === p.id),
        professor_escolas: escs.filter(e => e.professor_id === p.id)
            .map(e => ({ ...e, escolas: { nome: escolas.find(x => x.id === e.escola_id)?.nome } })),
        professor_disciplinas: discs.filter(d => d.professor_id === p.id)
            .map(d => ({ ...d, disciplinas: { nome: disciplinas.find(x => x.id === d.disciplina_id)?.nome } }))
    }));
}

let escolas = [], disciplinas = [];
const cache = { eventual: [], professor: [], escola: [], motivo: [] };
let edicao = null;

document.addEventListener('DOMContentLoaded', async () => {
    const user = await verificarAutenticacao();
    if (!user) return;
    const perfil = await obterPerfil(user.id);
    if (perfil?.tipo !== 'admin') { window.location.href = 'dashboard-escola.html'; return; }

    document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn, .tab-content').forEach(el => el.classList.remove('active'));
        btn.classList.add('active');
        $('tab-' + btn.dataset.tab).classList.add('active');
    }));

    const etapa = async (nome, fn) => { try { await fn(); } catch (e) { erroTela(nome, e); } };
    await etapa('escolas', carregarEscolas);
    await etapa('disciplinas', carregarDisciplinas);
    await etapa('formulários', async () => renderFormsNovos());
    await etapa('eventuais', carregarEventuais);
    await etapa('professores', carregarProfessores);
    await etapa('motivos', carregarMotivos);
    await etapa('painel e registros', iniciarNovasAbas);
});

// ===== BLOCOS DE FORMULÁRIO REUTILIZÁVEIS =====
const campo = (id, rotulo, valor = '', req = true, tipo = 'text') =>
    `<div class="form-group"><label>${rotulo}</label><input type="${tipo}" id="${id}" value="${esc(valor)}" ${req ? 'required' : ''}></div>`;

const checks = (name, itens, sel = []) => itens.map(i =>
    `<label style="display:inline-block;margin:0 14px 6px 0;font-weight:normal;"><input type="checkbox" name="${name}" value="${i.id}" ${sel.includes(i.id) ? 'checked' : ''} style="width:auto"> ${esc(i.nome)}</label>`).join('');

const marcados = (name) => [...document.querySelectorAll(`input[name="${name}"]:checked`)].map(c => +c.value);

// px = prefixo dos ids ('nv' = cadastro novo, 'ed' = edição)
function camposProf(px, eventual, item) {
    const dSel = (item?.professor_disciplinas || []).map(d => d.disciplina_id);
    let h = eventual ? '' : campo(px + 'Nome', 'Nome completo:', item?.nome);

    if (eventual) {
        const cSel = (item?.professor_categorias || []).map(c => c.categoria);
        const cls = Object.fromEntries((item?.professor_categorias || []).map(c => [c.categoria, c.classificacao]));
        h += `<div style="display:flex;gap:15px;flex-wrap:wrap;align-items:flex-end;">
            <div style="flex:1 1 260px;max-width:380px;">${campo(px + 'Nome', 'Nome completo:', item?.nome)}</div>
            <div style="flex:1 1 170px;max-width:220px;">${campo(px + 'Tel', 'Telefone / WhatsApp:', item?.telefone)}</div></div>` +
            `<div class="form-group"><label>Categorias em que atua (e posição na classificação):</label>${CATS.map(c =>
                `<label style="display:inline-block;margin-right:14px;font-weight:normal;"><input type="checkbox" name="${px}Cat" value="${c}" ${cSel.includes(c) ? 'checked' : ''} style="width:auto"> ${c}</label> <input type="number" min="1" id="${px}Class${CATS.indexOf(c)}" value="${cls[c] ?? ''}" placeholder="posição" title="Posição na lista de classificação" style="width:95px;padding:4px 8px;margin:0 14px 6px 0">`).join('')}</div>`;
    } else {
        const eSel = (item?.professor_escolas || []).map(e => e.escola_id);
        const sede = (item?.professor_escolas || []).find(e => e.sede)?.escola_id;
        h = `<div style="display:flex;gap:15px;flex-wrap:wrap;align-items:flex-end;">
            <div style="flex:1 1 300px;max-width:420px;">${h}</div>
            <div class="form-group" style="flex:1 1 180px;max-width:230px;"><label>Tipo de cadastro:</label><select id="${px}Tipo" onchange="toggleCargo('${px}')">${Object.entries(VINCULOS).map(([v, t]) =>
                `<option value="${v}" ${item?.tipo_vinculo === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
            <div class="form-group" id="${px}CargoBox" style="flex:1 1 170px;max-width:210px;display:${item?.tipo_vinculo === 'gestor' ? 'block' : 'none'}"><label>Tipo de gestor:</label><select id="${px}Cargo">${CARGOS.map(c => `<option value="${c}" ${item?.cargo_gestor === c ? 'selected' : ''}>${c.replace('Diretor ', '')}</option>`).join('')}</select></div></div>
            <div class="form-group"><label>Escolas onde atua (marque todas; deixe em branco se estiver afastado e sem escola):</label>${checks(px + 'Esc', escolas, eSel)}</div>
            <div class="form-group" style="max-width:340px;"><label>Escola Sede (onde tem mais aulas):</label><select id="${px}Sede">
                <option value="">Selecione...</option><option value="none" ${item && !sede ? 'selected' : ''}>Sem sede (afastado)</option>${escolas.map(e =>
                `<option value="${e.id}" ${e.id === sede ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</select></div>`;
    }
    h += `<div class="form-group" id="${px}DiscBox" style="display:${!eventual && item?.tipo_vinculo === 'gestor' ? 'none' : 'block'}"><label>Disciplinas:</label>${checks(px + 'Disc', disciplinas.filter(d => d.ativo || dSel.includes(d.id)), dSel)}</div>
        <div class="form-group"><label>Observações:</label>
        <textarea id="${px}Obs" rows="3" style="width:100%;padding:10px;border:2px solid #e2e8f0;border-radius:8px;font:inherit">${esc(item?.observacoes)}</textarea></div>`;
    return h;
}

function renderFormsNovos() {
    $('camposNovoEventual').innerHTML = camposProf('nve', true);
    $('camposNovoProfessor').innerHTML = camposProf('nvp', false);
}

// Salva professor/eventual + vínculos (escolas, disciplinas, categorias)
async function salvarProf(px, eventual, id) {
    const ok = (r) => { if (r.error) throw r.error; return r.data; };
    const db = window.supabase;
    const base = { nome: $(px + 'Nome').value.trim(), observacoes: $(px + 'Obs').value.trim() || null };
    const discs = marcados(px + 'Disc');
    let cats = [], escSel = [], sede = null;

    if (eventual) {
        cats = [...document.querySelectorAll(`input[name="${px}Cat"]:checked`)].map(c => c.value);
        if (!cats.length) throw new Error('Selecione ao menos uma categoria.');
        base.telefone = $(px + 'Tel').value.trim();
        base.tipo_vinculo = 'eventual';
    } else {
        escSel = marcados(px + 'Esc');
        const sedeVal = $(px + 'Sede').value;
        if (sedeVal === 'none' || !escSel.length) {
            sede = null; // professor afastado: sem escola sede
        } else {
            sede = +sedeVal || null;
            if (escSel.length === 1) sede = escSel[0];
            if (!sede || !escSel.includes(sede)) throw new Error('Informe a Escola Sede entre as escolas marcadas, ou escolha "Sem sede (afastado)".');
        }
        base.tipo_vinculo = $(px + 'Tipo').value;
        base.cargo_gestor = base.tipo_vinculo === 'gestor' ? $(px + 'Cargo').value : null;
    }

    if (id) ok(await db.from('professores').update(base).eq('id', id));
    else id = ok(await db.from('professores').insert([base]).select().single()).id;

    ok(await db.from('professor_disciplinas').delete().eq('professor_id', id));
    if (discs.length) ok(await db.from('professor_disciplinas').insert(discs.map(d => ({ professor_id: id, disciplina_id: d }))));

    if (eventual) {
        ok(await db.from('professor_categorias').delete().eq('professor_id', id));
        ok(await db.from('professor_categorias').insert(cats.map(categoria => ({
            professor_id: id, categoria,
            classificacao: parseInt($(px + 'Class' + CATS.indexOf(categoria)).value) || null }))));
    } else {
        ok(await db.from('professor_escolas').delete().eq('professor_id', id));
        if (escSel.length) ok(await db.from('professor_escolas').insert(escSel.map(e => ({ professor_id: id, escola_id: e, sede: e === sede }))));
    }
}

// Excluir de verdade; se tiver histórico, oferece desativar
window.excluir = async (id, recarregar) => {
    if (!confirm('Excluir este cadastro definitivamente?')) return;
    const db = window.supabase;
    const { error } = await db.from('professores').delete().eq('id', id);
    if (!error) { mostrarToast('Cadastro excluído.'); return recarregar(); }

    if (error.code === '23503') {
        if (!confirm('Este professor já tem registros de ausência/substituição e não pode ser apagado sem perder o histórico.\n\nDeseja apenas DESATIVAR? (ele sai das listas e o histórico é mantido)')) return;
        const r = await db.from('professores').update({ ativo: false }).eq('id', id);
        if (r.error) return mostrarToast(r.error.message, 'error');
        mostrarToast('Cadastro desativado.');
        return recarregar();
    }
    mostrarToast(error.message, 'error');
};

// ===== ESCOLAS =====
async function carregarEscolas() {
    const { data } = await window.supabase.from('escolas').select('*').order('nome');
    escolas = data || [];
    cache.escola = escolas;
    const { data: pf } = await window.supabase.from('perfis').select('escola_id').eq('tipo', 'escola');
    const comLogin = new Set((pf || []).map(x => x.escola_id));
    $('tabelaEscolas').querySelector('tbody').innerHTML = escolas.map(e => {
        const tem = comLogin.has(e.id);
        const btns = tem
            ? `<button class="btn-secondary" onclick="abrirLogin('redefinir_senha', ${e.id})">🔑 Senha</button>
               <button class="btn-secondary" onclick="abrirLogin('alterar_email', ${e.id})">✉️ E-mail</button>
               <button class="btn-danger" onclick="abrirLogin('remover', ${e.id})">Remover login</button>`
            : `<button class="btn-primary" onclick="abrirLogin('criar', ${e.id})">➕ Criar login</button>`;
        return `<tr><td>${esc(e.nome)}</td><td>${esc(e.email) || '-'}</td>
            <td>${tem ? '✅ Com login' : '— Sem login'}</td>
            <td style="white-space:nowrap">${btns} <button class="btn-secondary" onclick="abrirEdicao('escola', ${e.id})">Editar</button></td></tr>`;
    }).join('');
    $('filtroEscolaProf').innerHTML = '<option value="">Todas as escolas</option>' +
        escolas.map(e => `<option value="${e.id}">${esc(e.nome)}</option>`).join('');
}

on('formEscola', 'submit', async (e) => {
    e.preventDefault();
    const { error } = await window.supabase.from('escolas')
        .insert([{ nome: $('escolaNome').value.trim(), email: $('escolaEmail').value.trim() || null }]);
    if (error) return mostrarToast(error.message, 'error');
    e.target.reset(); mostrarToast('Escola cadastrada!');
    await carregarEscolas(); renderFormsNovos();
});

// ===== DISCIPLINAS =====
async function carregarDisciplinas() {
    const { data } = await window.supabase.from('disciplinas').select('*').order('nome');
    disciplinas = data || [];
    if ($('contDisc')) $('contDisc').textContent = `(${disciplinas.length})`;
    $('tabelaDisciplinas').querySelector('tbody').innerHTML = disciplinas.map(d => `
        <tr><td style="${d.ativo ? '' : 'color:#a0aec0;text-decoration:line-through'}">${esc(d.nome)}</td>
        <td style="text-align:right"><button class="btn-secondary" onclick="renomearDisciplina(${d.id})">Editar</button> <button class="btn-secondary" onclick="alternarDisciplina(${d.id}, ${!d.ativo})">${d.ativo ? 'Desativar' : 'Reativar'}</button></td></tr>`).join('');
}
on('formDisciplina', 'submit', async (e) => {
    e.preventDefault();
    const { error } = await window.supabase.from('disciplinas').insert([{ nome: $('disciplinaNome').value.trim() }]);
    if (error) return mostrarToast(error.code === '23505' ? 'Disciplina já existe.' : error.message, 'error');
    e.target.reset(); mostrarToast('Disciplina adicionada!');
    await carregarDisciplinas(); renderFormsNovos();
});
window.alternarDisciplina = async (id, ativo) => {
    await window.supabase.from('disciplinas').update({ ativo }).eq('id', id);
    await carregarDisciplinas(); renderFormsNovos();
};

// ===== EVENTUAIS =====
async function carregarEventuais() {
    cache.eventual = await carregarProfs(['eventual'], true);
    renderEventuais();
}
function renderEventuais() {
    const q = semAcento($('buscaEventual')?.value || '');
    const mostrarInativos = !!$('chkInativosEv')?.checked;
    const lista = cache.eventual.filter(p => (p.ativo !== false || mostrarInativos) &&
        (!q || semAcento(p.nome).includes(q) ||
            p.professor_disciplinas.some(d => semAcento(d.disciplinas?.nome).includes(q))));
    if (q && $('detEventuais')) $('detEventuais').open = true; // abre ao buscar
    if ($('contEv')) $('contEv').textContent = `(${lista.length})`;
    $('tabelaEventuais').querySelector('tbody').innerHTML = lista.map(p => {
        const inativo = p.ativo === false;
        return `
        <tr style="${inativo ? 'opacity:.6' : ''}"><td>${esc(p.nome)}${inativo ? ' <span class="badge-inativo" style="background:#e2e8f0;color:#4a5568;border-radius:6px;padding:2px 6px;font-size:11px;">Desativado</span>' : ''}${p.observacoes ? ` <span title="${esc(p.observacoes)}">📝</span>` : ''}</td>
        <td>${esc(p.telefone) || '-'}</td>
        <td>${p.professor_categorias.map(c => c.classificacao ? `${c.categoria} (${c.classificacao}º)` : c.categoria).join(', ')}</td>
        <td>${p.professor_disciplinas.map(d => esc(d.disciplinas?.nome)).join(', ') || '-'}</td>
        <td style="white-space:nowrap"><button class="btn-secondary" onclick="abrirEdicao('eventual', ${p.id})">Editar</button>
        <button class="pg-desativar" onclick="alternarProf(${p.id}, ${inativo}, carregarEventuais)">${inativo ? 'Reativar' : 'Desativar'}</button>
        <button class="btn-danger" onclick="excluir(${p.id}, carregarEventuais)">Excluir</button></td></tr>`;
    }).join('');
}
// Desativar / reativar (o histórico de substituições é mantido; as escolas deixam de ver o eventual)
window.alternarProf = async (id, ativo, recarregar) => {
    if (!ativo && !confirm('Desativar este cadastro?\n\nEle some das listas das escolas, mas o histórico é mantido. Você pode reativar depois.')) return;
    const { error } = await window.supabase.from('professores').update({ ativo }).eq('id', id);
    if (error) return mostrarToast(error.message, 'error');
    mostrarToast(ativo ? 'Cadastro reativado.' : 'Cadastro desativado.');
    recarregar();
};
// Busca por nome/disciplina + opção de mostrar desativados (criados aqui, acima da tabela)
(() => {
    const tab = $('tabelaEventuais');
    if (!tab || $('buscaEventual')) return;
    const bloco = document.createElement('div');
    bloco.innerHTML = `<div class="form-group"><input type="text" id="buscaEventual" placeholder="🔍 Buscar por nome ou disciplina..."></div>
        <label style="font-weight:normal;display:block;margin-bottom:10px;"><input type="checkbox" id="chkInativosEv" style="width:auto"> Mostrar desativados</label>`;
    (tab.closest('.table-container') || tab).before(bloco);
    $('buscaEventual').addEventListener('input', renderEventuais);
    $('chkInativosEv').addEventListener('change', renderEventuais);
})();
on('formEventual', 'submit', async (e) => {
    e.preventDefault();
    try { await salvarProf('nve', true); } catch (err) { return mostrarToast(err.message, 'error'); }
    mostrarToast('Eventual cadastrado!'); renderFormsNovos(); carregarEventuais();
});

// ===== PROFESSORES E GESTORES (um cadastro, várias escolas) =====
async function carregarProfessores() {
    cache.professor = await carregarProfs(['efetivo', 'contratado', 'gestor'], true);
    renderProfessores();
}
// Estilos da lista de professores e gestores
(() => {
    if (document.getElementById('estiloListaProf')) return;
    const st = document.createElement('style');
    st.id = 'estiloListaProf';
    st.textContent = `
    .resumo-retratil { cursor: pointer; list-style: none; display: flex; align-items: center; gap: 8px; user-select: none; }
    .resumo-retratil::-webkit-details-marker { display: none; }
    .resumo-retratil::before { content: '▶'; font-size: 12px; color: #718096; transition: transform .15s; }
    details[open] > .resumo-retratil::before { transform: rotate(90deg); }
    .resumo-retratil h2 { margin: 0; }
    details[open] > .resumo-retratil { margin-bottom: 12px; }
    .lista-pg td { vertical-align: top; padding: 12px 10px; }
    .lista-pg .pg-nome { font-weight: 600; color: #2d3748; }
    .lista-pg .chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .chip { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 12px; background: #edf2f7; color: #4a5568; }
    .chip-sede { background: #ebf8ff; color: #2b6cb0; font-weight: 600; }
    .chip-disc { background: #f0fff4; color: #276749; }
    .chip-efetivo { background: #e6fffa; color: #234e52; }
    .chip-contratado { background: #fffaf0; color: #9c4221; }
    .chip-gestor { background: #faf5ff; color: #553c9a; font-weight: 600; }
    .chip-off { background: #e2e8f0; color: #4a5568; margin-left: 6px; }
    .pg-acoes { display: flex; flex-wrap: nowrap; gap: 4px; }
    .lista-pg .pg-acoes button { padding: 3px 8px; font-size: 12px; font-weight: 500; line-height: 1.3; border-radius: 6px; border: 1px solid transparent; box-shadow: none; width: auto; margin: 0; white-space: nowrap; cursor: pointer; transition: background .15s; }
    .lista-pg .pg-acoes .pg-editar { background: #ebf8ff; color: #2b6cb0; border-color: #bee3f8; }
    .lista-pg .pg-acoes .pg-editar:hover { background: #bee3f8; }
    .lista-pg .pg-acoes .pg-desativar { background: #f7fafc; color: #4a5568; border-color: #e2e8f0; }
    .lista-pg .pg-acoes .pg-desativar:hover { background: #e2e8f0; }
    .lista-pg .pg-acoes .pg-excluir { background: #fff5f5; color: #c53030; border-color: #fed7d7; }
    .lista-pg .pg-acoes .pg-excluir:hover { background: #fed7d7; }
    .contador { font-size: 14px; font-weight: normal; color: #718096; }
    .lista-pg .vazio { text-align: center; color: #718096; padding: 20px; }`;
    document.head.appendChild(st);
})();
function linhaProfGestor(p, ehGestor) {
    const inativo = p.ativo === false;
    const escs = [...p.professor_escolas].sort((a, b) => (b.sede ? 1 : 0) - (a.sede ? 1 : 0))
        .map(e => `<span class="chip ${e.sede ? 'chip-sede' : ''}">${e.sede ? '★ ' : ''}${esc(e.escolas?.nome)}</span>`).join('')
        || '<span style="color:#a0aec0">-</span>';
    const nome = `<div class="pg-nome">${esc(p.nome)}${inativo ? '<span class="chip chip-off">Desativado</span>' : ''}${p.observacoes ? ` <span title="${esc(p.observacoes)}">📝</span>` : ''}</div>`;
    const vinculo = ehGestor
        ? `<span class="chip chip-gestor">${esc(p.cargo_gestor || 'Sem tipo')}</span>`
        : `<span class="chip chip-${esc(p.tipo_vinculo)}">${p.tipo_vinculo === 'efetivo' ? 'Efetivo' : 'Contratado'}</span>`;
    const discs = p.professor_disciplinas.map(d => `<span class="chip chip-disc">${esc(d.disciplinas?.nome)}</span>`).join('')
        || '<span style="color:#a0aec0">-</span>';
    return `<tr style="${inativo ? 'opacity:.6' : ''}">
        <td>${nome}</td><td>${vinculo}</td>
        <td><div class="chips">${escs}</div></td>
        ${ehGestor ? '' : `<td><div class="chips">${discs}</div></td>`}
        <td><div class="pg-acoes"><button class="pg-editar" onclick="abrirEdicao('professor', ${p.id})">Editar</button>
        <button class="pg-desativar" onclick="alternarProf(${p.id}, ${inativo}, carregarProfessores)">${inativo ? 'Reativar' : 'Desativar'}</button>
        <button class="pg-excluir" onclick="excluir(${p.id}, carregarProfessores)">Excluir</button></div></td></tr>`;
}
function renderProfessores() {
    const f = +$('filtroEscolaProf').value || null;
    const q = semAcento($('buscaProf')?.value || '');
    const mostrarInativos = !!$('chkInativosProf')?.checked;
    const lista = cache.professor.filter(p => (p.ativo !== false || mostrarInativos) &&
        (!f || p.professor_escolas.some(e => e.escola_id === f)) &&
        (!q || semAcento(p.nome).includes(q) || semAcento(p.cargo_gestor).includes(q) ||
            p.professor_disciplinas.some(d => semAcento(d.disciplinas?.nome).includes(q))));
    const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });
    const gestores = lista.filter(p => p.tipo_vinculo === 'gestor').sort((a, b) => {
        const ia = CARGOS.indexOf(a.cargo_gestor), ib = CARGOS.indexOf(b.cargo_gestor);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || porNome(a, b);
    });
    const professores = lista.filter(p => p.tipo_vinculo !== 'gestor').sort(porNome);
    const preencher = (idTabela, itens, ehGestor, colunas, vazio) => {
        $(idTabela).querySelector('tbody').innerHTML = itens.length
            ? itens.map(p => linhaProfGestor(p, ehGestor)).join('')
            : `<tr><td colspan="${colunas}" class="vazio">${vazio}</td></tr>`;
    };
    if ((q || f) && $('detProfessores')) $('detProfessores').open = true; // abre ao buscar/filtrar
    if ((q || f) && $('detGestores')) $('detGestores').open = true;
    preencher('tabelaProfessores', professores, false, 5, 'Nenhum professor encontrado.');
    preencher('tabelaGestores', gestores, true, 4, 'Nenhum gestor encontrado.');
    if ($('contProf')) $('contProf').textContent = `(${professores.length})`;
    if ($('contGestor')) $('contGestor').textContent = `(${gestores.length})`;
}
on('filtroEscolaProf', 'change', renderProfessores);
// Campo de busca por nome ou disciplina (criado aqui, ao lado do filtro de escola)
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
(() => {
    const sel = $('filtroEscolaProf');
    if (!sel || $('buscaProf')) return;
    const busca = document.createElement('div');
    busca.className = 'form-group';
    busca.innerHTML = '<input type="text" id="buscaProf" placeholder="🔍 Buscar por nome ou disciplina..." style="max-width:340px">' +
        '<label style="font-weight:normal;display:block;margin-top:8px;"><input type="checkbox" id="chkInativosProf" style="width:auto"> Mostrar desativados</label>';
    sel.style.maxWidth = '340px';
    sel.parentElement.before(busca);
    $('buscaProf').addEventListener('input', renderProfessores);
    $('chkInativosProf').addEventListener('change', renderProfessores);
})();
on('formProfessor', 'submit', async (e) => {
    e.preventDefault();
    try { await salvarProf('nvp', false); } catch (err) { return mostrarToast(err.message, 'error'); }
    mostrarToast('Professor cadastrado!'); renderFormsNovos(); carregarProfessores();
});

// ===== MOTIVOS DE FALTA =====
async function carregarMotivos() {
    const { data } = await window.supabase.from('motivos_ausencia').select('*').order('nome');
    cache.motivo = data || [];
    if ($('contMot')) $('contMot').textContent = `(${cache.motivo.length})`;
    $('tabelaMotivos').querySelector('tbody').innerHTML = cache.motivo.map(m => `
        <tr><td style="${m.ativo ? '' : 'color:#a0aec0;text-decoration:line-through'}">${esc(m.nome)}</td>
        <td style="text-align:right"><button class="btn-secondary" onclick="abrirEdicao('motivo', ${m.id})">Editar</button>
        <button class="btn-secondary" onclick="alternarMotivo(${m.id}, ${!m.ativo})">${m.ativo ? 'Desativar' : 'Reativar'}</button></td></tr>`).join('');
}
on('formMotivo', 'submit', async (e) => {
    e.preventDefault();
    const { error } = await window.supabase.from('motivos_ausencia').insert([{ nome: $('motivoNome').value.trim() }]);
    if (error) return mostrarToast(error.code === '23505' ? 'Motivo já existe.' : error.message, 'error');
    e.target.reset(); mostrarToast('Motivo adicionado!'); carregarMotivos();
});
window.alternarMotivo = async (id, ativo) => {
    await window.supabase.from('motivos_ausencia').update({ ativo }).eq('id', id);
    carregarMotivos();
};

// ===== JANELA DE EDIÇÃO =====
window.abrirEdicao = (tipo, id) => {
    const item = cache[tipo].find(x => x.id === id);
    if (!item) return;
    edicao = { tipo, id };
    const titulos = { eventual: 'Editar Eventual', professor: 'Editar Professor / Gestor', escola: 'Editar Escola', motivo: 'Editar Motivo' };
    let html;
    if (tipo === 'eventual') html = camposProf('ed', true, item);
    else if (tipo === 'professor') html = camposProf('ed', false, item);
    else if (tipo === 'escola') html = campo('edNome', 'Nome da escola:', item.nome) + campo('edEmail', 'E-mail:', item.email, false, 'email');
    else html = campo('edNome', 'Motivo:', item.nome);
    $('modalTitulo').textContent = titulos[tipo];
    $('modalCampos').innerHTML = html;
    $('modalEditar').style.display = 'flex';
};
window.fecharModal = () => { $('modalEditar').style.display = 'none'; edicao = null; };

on('formEditar', 'submit', async (e) => {
    e.preventDefault();
    if (edicao.tipo.startsWith('login:')) return salvarLogin();
    const { tipo, id } = edicao;
    const db = window.supabase;
    try {
        if (tipo === 'eventual' || tipo === 'professor') {
            await salvarProf('ed', tipo === 'eventual', id);
            tipo === 'eventual' ? carregarEventuais() : carregarProfessores();
        } else {
            const nome = $('edNome').value.trim();
            const r = tipo === 'escola'
                ? await db.from('escolas').update({ nome, email: $('edEmail').value.trim() || null }).eq('id', id)
                : await db.from('motivos_ausencia').update({ nome }).eq('id', id);
            if (r.error) throw r.error;
            tipo === 'escola' ? (await carregarEscolas(), renderFormsNovos()) : carregarMotivos();
        }
    } catch (err) {
        return mostrarToast(err.code === '23505' ? 'Já existe um cadastro com esse valor.' : err.message, 'error');
    }
    fecharModal();
    mostrarToast('Alterações salvas!');
});

// ===== DIAGNÓSTICO NA TELA =====
function banner() {
    let b = document.getElementById('diag');
    if (!b) {
        b = document.createElement('div');
        b.id = 'diag';
        b.style.cssText = 'font-size:12px;color:#718096;margin-bottom:10px;';
        document.querySelector('.container').prepend(b);
    }
    return b;
}
function erroTela(nome, e) {
    console.error(nome, e);
    banner().insertAdjacentHTML('beforeend', `<div style="color:#c53030;font-weight:600;">⚠️ Erro em ${esc(nome)}: ${esc(e?.message || e)}</div>`);
}

// ===== LOGIN DAS ESCOLAS (Edge Function "gerenciar-login") =====
window.gerarSenha = () => {
    const c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    return [...crypto.getRandomValues(new Uint32Array(10))].map(n => c[n % c.length]).join('');
};

async function chamarLogin(body) {
    const { data, error } = await window.supabase.functions.invoke('gerenciar-login', { body });
    if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); if (j?.erro) msg = j.erro; } catch (_) {}
        throw new Error(msg);
    }
    if (data?.erro) throw new Error(data.erro);
    return data;
}

window.abrirLogin = (acao, escolaId) => {
    const e = cache.escola.find(x => x.id === escolaId);
    if (!e) return;
    edicao = { tipo: 'login:' + acao, id: escolaId };

    const emailBox = campo('lgEmail', 'E-mail de acesso da escola:', e.email || '', true, 'email');
    const senhaBox = `<div class="form-group"><label>Senha provisória (mínimo 8 caracteres):</label>
        <div style="display:flex;gap:8px;"><input type="text" id="lgSenha" minlength="8" required value="${gerarSenha()}">
        <button type="button" class="btn-secondary" onclick="document.getElementById('lgSenha').value = gerarSenha()">Gerar outra</button></div>
        <small style="color:#718096">Anote e informe à escola. Depois ela pode trocar em "Alterar senha".</small></div>`;

    const telas = {
        criar: ['Criar login — ' + e.nome, emailBox + senhaBox],
        redefinir_senha: ['Nova senha — ' + e.nome, senhaBox],
        alterar_email: ['Alterar e-mail — ' + e.nome, emailBox],
        remover: ['Remover login — ' + e.nome, '<p>O login desta escola será apagado. Os registros já feitos são mantidos, mas ela não conseguirá entrar até você criar um novo login.</p>']
    };
    $('modalTitulo').textContent = telas[acao][0];
    $('modalCampos').innerHTML = telas[acao][1];
    $('modalEditar').style.display = 'flex';
};

async function salvarLogin() {
    const acao = edicao.tipo.split(':')[1];
    const body = { acao, escola_id: edicao.id };
    if (acao === 'criar' || acao === 'alterar_email') body.email = $('lgEmail').value.trim();
    if (acao === 'criar' || acao === 'redefinir_senha') body.senha = $('lgSenha').value;
    if (acao === 'remover' && !confirm('Confirma remover o login desta escola?')) return;

    try {
        await chamarLogin(body);
    } catch (err) {
        return mostrarToast(err.message, 'error');
    }
    fecharModal();
    await carregarEscolas();
    if (body.senha) prompt('Login pronto! Copie os dados de acesso e envie à escola:', `E-mail: ${body.email || cache.escola.find(x => x.id === body.escola_id)?.email} | Senha: ${body.senha}`);
    else mostrarToast('Feito!', 'success');
}

// ===== CICLOS (20 a 19) =====
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const br = (s) => s ? s.split('-').reverse().join('/') : '-';
const dataHora = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function opcoesCiclos() {
    const hoje = new Date();
    let ano = hoje.getFullYear(), mes = hoje.getMonth();
    if (hoje.getDate() < 20) mes -= 1;
    const lista = [];
    for (let i = 0; i < 18; i++) {
        const ini = new Date(ano, mes - i, 20), fim = new Date(ano, mes - i + 1, 19);
        lista.push(`<option value="${iso(ini)}|${iso(fim)}">${br(iso(ini))} a ${br(iso(fim))}</option>`);
    }
    return lista.join('');
}

async function iniciarNovasAbas() {
    $('selCicloPainel').innerHTML = opcoesCiclos();
    $('selCicloReg').innerHTML = opcoesCiclos();
    $('selEscolaReg').innerHTML = '<option value="">Todas as escolas</option>' +
        escolas.map(e => `<option value="${e.id}">${esc(e.nome)}</option>`).join('');
    on('selCicloPainel', 'change', carregarPainel);
    ['selCicloReg', 'selEscolaReg', 'chkCancelados'].forEach(id => on(id, 'change', carregarRegistrosAdmin));
    on('selProfReg', 'change', renderRegistrosAdmin);
    on('btnNovoReg', 'click', () => {
        const escolaId = $('selEscolaReg').value;
        if (!escolaId) return mostrarToast('Selecione uma escola no filtro "Escola" para adicionar um registro.', 'warning');
        window.location.href = `dashboard-escola.html?escola=${escolaId}`; // modo administrador: sem limite de data
    });
    on('btnPdfGeral', 'click', () => pdfAusencias(false));
    on('btnPdfProf', 'click', () => pdfAusencias(true));
    on('btnBackupJson', 'click', () => fazerBackup('json'));
    on('btnBackupCsv', 'click', () => fazerBackup('csv'));
    document.querySelectorAll('.tab-btn').forEach(b => b.addEventListener('click', () => {
        if (b.dataset.tab === 'painel') carregarPainel();
        if (b.dataset.tab === 'registros') carregarRegistrosAdmin();
        if (b.dataset.tab === 'historico') carregarHistorico();
    }));
    await carregarPainel();
}

// ===== PAINEL DO CICLO =====
(() => {
    const st = document.createElement('style');
    st.textContent = `
    .bloco-retratil { margin-bottom: 22px; }
    .bloco-retratil > summary h3 { margin: 0; font-size: 17px; }
    .bloco-retratil > summary .contador { font-size: 14px; }
    .link-ficha { color: #5a67d8; font-weight: 600; text-decoration: none; cursor: pointer; }
    .link-ficha:hover { text-decoration: underline; }
    #tabelaRegistrosAdmin th, #tabelaRegistrosAdmin td { padding: 8px 6px; font-size: 13px; }
    #tabelaRegistrosAdmin th:last-child, #tabelaRegistrosAdmin td:last-child { position: sticky; right: 0; background: #fff; box-shadow: -4px 0 6px -4px rgba(0,0,0,.2); }
    #tabelaRegistrosAdmin th:last-child { background: #f7fafc; }`;
    document.head.appendChild(st);
})();

// Abre a aba Registros já filtrada pela escola e pelo ciclo do painel
window.verRegistrosEscola = (escolaId, ciclo) => {
    $('selCicloReg').value = ciclo;
    $('selEscolaReg').value = escolaId;
    $('selProfReg').value = '';
    document.querySelector('.tab-btn[data-tab="registros"]').click();
    window.scrollTo(0, 0);
};

async function carregarPainel() {
    const box = $('painelConteudo');
    const [ini, fim] = $('selCicloPainel').value.split('|');
    box.textContent = 'Carregando...';
    const [{ data, error }, rh] = await Promise.all([
        window.supabase.rpc('rpc_painel_ciclo', { p_inicio: ini, p_fim: fim }),
        window.supabase.rpc('rpc_relatorio_rh', { p_inicio: ini, p_fim: fim })]);
    if (error) { box.innerHTML = `<p style="color:#c53030">${esc(error.message)}. Verifique se o migracao_6.sql foi executado.</p>`; return; }

    const t = data.totais;
    const tile = (n, rot, cor = '#667eea') => `<div style="background:#f7fafc;border-left:4px solid ${cor};border-radius:10px;padding:14px;">
        <div style="font-size:26px;font-weight:700;color:${cor}">${n}</div><div style="font-size:12px;color:#718096">${rot}</div></div>`;
    const tabela = (cab, linhas) => linhas.length
        ? `<div class="table-container"><table class="data-table"><thead><tr>${cab.map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>${linhas.join('')}</tbody></table></div>`
        : '<p style="color:#718096;font-size:14px;">Nada neste ciclo.</p>';
    const bloco = (titulo, qtd, conteudo, aberto = false) => `<details class="bloco-retratil" ${aberto ? 'open' : ''}>
        <summary class="resumo-retratil"><h3>${titulo} <span class="contador">(${qtd})</span></h3></summary>${conteudo}</details>`;

    // Link para a Ficha Individual do eventual (abre em Relatórios já com o professor e o período)
    const idEventual = (o) => o.professor_id ?? cache.eventual.find(p => semAcento(p.nome) === semAcento(o.nome))?.id;
    const linkFicha = (o) => {
        const id = idEventual(o);
        return id ? `<a class="link-ficha" title="Abrir a ficha individual para conferir as aulas" href="relatorio.html?prof=${id}&ini=${ini}&fim=${fim}">${esc(o.nome)}</a>` : esc(o.nome);
    };
    // Link para os registros da escola
    const linkEscola = (e) => {
        const id = e.escola_id ?? escolas.find(x => semAcento(x.nome) === semAcento(e.nome))?.id;
        return id ? `<a class="link-ficha" href="#" title="Ver os registros desta escola" onclick="verRegistrosEscola(${id}, '${ini}|${fim}'); return false;">${esc(e.nome)}</a>` : esc(e.nome);
    };

    const limite = data.proximos_limite.map(p => {
        const cor = p.dias >= 15 ? '#e53e3e' : '#ed8936';
        return `<tr><td>${linkFicha(p)}</td><td>${p.dias} / 15 ${p.dias >= 15 ? '🚫' : ''}
            <div style="background:#e2e8f0;border-radius:6px;height:8px;margin-top:4px;"><div style="width:${Math.min(100, p.dias / 15 * 100)}%;background:${cor};height:8px;border-radius:6px;"></div></div></td><td>${p.aulas}</td></tr>`;
    });
    let eventuaisHtml;
    if (rh.error) {
        eventuaisHtml = `<p style="color:#c53030;font-size:14px;">${esc(rh.error.message)}</p>`;
    } else {
        const lista = (rh.data || []).slice().sort((a, b) => String(a.nome).localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' }));
        eventuaisHtml = bloco('📋 Eventuais com registro no período', lista.length,
            '<small style="color:#718096;display:block;margin-bottom:8px;">Clique no nome para abrir a Ficha Individual, conferir as aulas e imprimir os relatórios.</small>' +
            tabela(['Professor', 'Dias', 'Total de aulas', 'Conferidas', 'Pendentes'], lista.map(r =>
                `<tr><td>${linkFicha(r)}</td><td>${r.dias}</td><td><b>${r.total_aulas}</b></td>
                <td style="color:#38a169">${r.aulas_pagas}</td><td style="color:#dd6b20">${r.aulas_pendentes}</td></tr>`)));
    }
    const escolasHtml = data.por_escola.map(e => `<tr><td>${linkEscola(e)}</td><td>${e.ausencias}</td><td>${e.aulas}</td></tr>`);
    const motivos = data.por_motivo.map(m => `<tr><td>${esc(m.motivo)}</td><td>${m.qtd}</td></tr>`);

    box.innerHTML = `
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:25px;">
            ${tile(t.aulas, 'Aulas de eventuais')}${tile(t.conferidas, 'Aulas conferidas', '#38a169')}
            ${tile(t.pendentes, 'Aulas pendentes de conferência', '#dd6b20')}${tile(t.eventuais, 'Eventuais atuando')}
            ${tile(data.ausencias, 'Ausências registradas')}${tile(data.sem_substituto, 'Ausências sem substituto', '#e53e3e')}
        </div>
        ${bloco('⚠️ Eventuais com 10 dias ou mais', limite.length,
            '<small style="color:#718096;display:block;margin-bottom:8px;">Clique no nome para abrir a Ficha Individual.</small>' + tabela(['Professor', 'Dias trabalhados', 'Aulas'], limite))}
        ${eventuaisHtml}
        ${bloco('🏫 Por escola', escolasHtml.length,
            '<small style="color:#718096;display:block;margin-bottom:8px;">Clique no nome da escola para ver os registros dela neste ciclo.</small>' + tabela(['Escola', 'Ausências', 'Aulas de eventuais'], escolasHtml))}
        ${bloco('📝 Motivos de falta', motivos.length, tabela(['Motivo', 'Quantidade'], motivos))}`;
}

// ===== REGISTROS (admin: consultar, cancelar e imprimir) =====
let regAdminTodos = [];

async function carregarRegistrosAdmin() {
    const [ini, fim] = $('selCicloReg').value.split('|');
    let q = window.supabase.from('ausencias').select(`
        id, escola_id, data_inicio, data_fim, motivo, houve_substituto, cancelado, motivo_cancelamento, sem_professor, professor_titular_id,
        escolas(nome), professores:professor_titular_id(nome),
        substituicoes(tipo_substituto, gestor_cargo, professores:professor_substituto_id(nome), substituicoes_dias(qtd_aulas, pago))`)
        .lte('data_inicio', fim).gte('data_fim', ini).order('data_inicio', { ascending: false }).limit(500);
    if ($('selEscolaReg').value) q = q.eq('escola_id', $('selEscolaReg').value);
    if (!$('chkCancelados').checked) q = q.eq('cancelado', false);

    const { data, error } = await q;
    const tbody = $('tabelaRegistrosAdmin').querySelector('tbody');
    if (error) { regAdminTodos = []; tbody.innerHTML = `<tr><td colspan="8" style="color:#c53030">${esc(error.message)}</td></tr>`; return; }

    regAdminTodos = data.map(a => {
        const sub = a.substituicoes?.[0];
        const dias = sub?.substituicoes_dias || [];
        return {
            id: a.id, escolaId: a.escola_id, escola: a.escolas?.nome || '-', ini: a.data_inicio, fim: a.data_fim, motivo: a.motivo || '-',
            semProf: !!a.sem_professor, profId: a.professor_titular_id, prof: a.sem_professor ? 'Turma sem professor' : (a.professores?.nome || '-'),
            houveSub: a.houve_substituto, subNome: sub?.professores?.nome, subTipo: sub?.tipo_substituto, subCargo: sub?.gestor_cargo,
            aulas: dias.reduce((t, d) => t + d.qtd_aulas, 0), pagos: dias.filter(d => d.pago).length, totalDias: dias.length,
            cancelado: a.cancelado, motivoCancel: a.motivo_cancelamento
        };
    });

    // Lista de professores ausentes (filtro + PDF por professor)
    const sel = $('selProfReg'), atual = sel.value;
    const profs = new Map();
    regAdminTodos.filter(r => !r.semProf && r.profId).forEach(r => profs.set(String(r.profId), r.prof));
    sel.innerHTML = '<option value="">Todos</option>' + [...profs.entries()]
        .sort((a, b) => a[1].localeCompare(b[1], 'pt-BR', { sensitivity: 'base' }))
        .map(([id, nome]) => `<option value="${id}">${esc(nome)}</option>`).join('');
    sel.value = profs.has(atual) ? atual : '';
    renderRegistrosAdmin();
}

function renderRegistrosAdmin() {
    const tbody = $('tabelaRegistrosAdmin').querySelector('tbody');
    const fp = $('selProfReg').value;
    const lista = regAdminTodos.filter(r => !fp || String(r.profId) === fp);
    if (!lista.length) { tbody.innerHTML = '<tr><td colspan="8">Nenhum registro neste filtro.</td></tr>'; return; }

    tbody.innerHTML = lista.map(a => {
        const quem = !a.houveSub ? '<i>Sem substituto</i>'
            : `${esc(a.subNome)} <small>(${a.subTipo === 'gestor' ? 'Gestor ' + esc((a.subCargo || '').replace('Diretor ', '')) : a.subTipo})</small>`;
        const situacao = a.cancelado ? `<span style="color:#c53030">❌ Cancelado${a.motivoCancel ? ' — ' + esc(a.motivoCancel) : ''}</span>`
            : a.pagos ? (a.pagos === a.totalDias ? '🔒 Conferido' : '🔒 Parcial') : '—';
        // O administrador pode editar e excluir sempre, inclusive registros já conferidos
        const acao = a.cancelado ? '' : `<button class="btn-secondary" onclick="editarRegistroAdmin(${a.id}, ${a.escolaId}, ${a.pagos ? 'true' : 'false'})">Editar</button>
            <button class="btn-danger" onclick="cancelarRegistroAdmin(${a.id}, ${a.pagos ? 'true' : 'false'})">Excluir</button>`;
        const per = a.ini === a.fim ? br(a.ini) : `${br(a.ini)} a ${br(a.fim)}`;
        return `<tr style="${a.cancelado ? 'opacity:.6' : ''}"><td>${per}</td><td>${esc(a.escola)}</td>
            <td>${a.semProf ? '<i>Turma sem professor</i>' : esc(a.prof)}</td><td>${esc(a.motivo)}</td>
            <td>${quem}</td><td>${a.aulas || '-'}</td><td>${situacao}</td><td style="white-space:nowrap">${acao}</td></tr>`;
    }).join('');
}

// ----- PDF de ausências (geral ou por professor) -----
async function pdfLogo() {
    try {
        const r = await fetch(encodeURI('Santa Branca Logo.png'));
        if (!r.ok) return null;
        const b = await r.blob();
        if (!b.type.startsWith('image/')) return null;
        const url = await new Promise(res => { const f = new FileReader(); f.onload = () => res(f.result); f.readAsDataURL(b); });
        const dim = await new Promise(res => { const i = new Image(); i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight }); i.onerror = () => res(null); i.src = url; });
        return { url, dim, tipo: b.type.includes('png') ? 'PNG' : 'JPEG' };
    } catch { return null; }
}

async function pdfAusencias(porProfessor) {
    const profId = $('selProfReg').value;
    if (porProfessor && !profId) return mostrarToast('Selecione um professor na lista "Professor ausente".', 'warning');
    // Relatório de ausências: não inclui registros cancelados
    let lista = regAdminTodos.filter(r => !r.cancelado && (!porProfessor || String(r.profId) === profId));
    if (!lista.length) return mostrarToast('Não há registros para imprimir neste filtro.', 'warning');
    lista = lista.slice().sort((a, b) => porProfessor ? a.ini.localeCompare(b.ini)
        : a.prof.localeCompare(b.prof, 'pt-BR', { sensitivity: 'base' }) || a.ini.localeCompare(b.ini));

    let janela = null;
    try { janela = window.open('', '_blank'); } catch { /* pop-up bloqueado */ }
    try {
        if (!window.jspdf) throw new Error('A biblioteca de PDF não carregou. Verifique a internet/bloqueadores e recarregue a página.');
        const doc = new window.jspdf.jsPDF({ orientation: 'landscape' });
        if (typeof doc.autoTable !== 'function') throw new Error('O plugin de tabelas do PDF não carregou. Recarregue a página.');
        const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();

        const logo = await pdfLogo();
        if (logo) {
            try {
                let w = 38, h = 20;
                if (logo.dim) { const k = Math.min(38 / logo.dim.w, 20 / logo.dim.h); w = logo.dim.w * k; h = logo.dim.h * k; }
                doc.addImage(logo.url, logo.tipo, 14, 8, w, h);
            } catch (e) { console.warn('Logo ignorado:', e); }
        }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(15);
        doc.text('PREFEITURA DE SANTA BRANCA', W / 2, 16, { align: 'center' });
        doc.setFont('helvetica', 'normal'); doc.setFontSize(12);
        doc.text('Secretaria Municipal de Educação', W / 2, 23, { align: 'center' });
        doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
        doc.text(porProfessor ? 'RELATÓRIO DE AUSÊNCIAS - PROFESSOR' : 'RELATÓRIO GERAL DE AUSÊNCIAS DE PROFESSORES', W / 2, 36, { align: 'center' });

        const ciclo = $('selCicloReg').selectedOptions[0].text;
        const escolaSel = $('selEscolaReg').value ? $('selEscolaReg').selectedOptions[0].text : 'Todas as escolas';
        const info = [];
        if (porProfessor) info.push(`Professor: ${$('selProfReg').selectedOptions[0].text}`);
        info.push(`Escola: ${escolaSel}`, `Período: ${ciclo}`);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
        info.forEach((t, i) => doc.text(t, 14, 45 + i * 6));

        const quem = (r) => !r.houveSub ? 'Sem substituto'
            : `${r.subNome || '-'} (${r.subTipo === 'gestor' ? 'Gestor ' + (r.subCargo || '').replace('Diretor ', '') : r.subTipo})`;
        const per = (r) => r.ini === r.fim ? br(r.ini) : `${br(r.ini)} a ${br(r.fim)}`;
        const cab = porProfessor ? ['Período', 'Escola', 'Motivo', 'Substituto', 'Aulas subst.']
            : ['Professor ausente', 'Período', 'Escola', 'Motivo', 'Substituto', 'Aulas subst.'];
        const corpo = lista.map(r => porProfessor ? [per(r), r.escola, r.motivo, quem(r), r.aulas || '-']
            : [r.prof, per(r), r.escola, r.motivo, quem(r), r.aulas || '-']);
        const ultima = cab.length - 1;

        doc.autoTable({
            startY: 45 + info.length * 6 + 2, theme: 'grid', styles: { fontSize: 9 }, headStyles: { fillColor: [102, 126, 234] },
            head: [cab], body: corpo, columnStyles: { [ultima]: { halign: 'center', cellWidth: 24 } }
        });

        let fy = doc.lastAutoTable.finalY + 10;
        if (fy > H - 20) { doc.addPage(); fy = 20; }
        doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
        const totalAulas = lista.reduce((t, r) => t + r.aulas, 0);
        doc.text(`Total de ausências registradas: ${lista.length}   |   Aulas dadas por substitutos: ${totalAulas}`, 14, fy);

        const n = doc.internal.getNumberOfPages();
        for (let p = 1; p <= n; p++) {
            doc.setPage(p); doc.setFontSize(8); doc.setFont('helvetica', 'normal');
            doc.text(`Emitido em ${new Date().toLocaleDateString('pt-BR')} - Página ${p}/${n}`, W / 2, H - 8, { align: 'center' });
        }
        const slug = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_');
        const arquivo = porProfessor
            ? `Ausencias_${slug($('selProfReg').selectedOptions[0].text)}_${slug(ciclo)}.pdf`
            : `Ausencias_Geral_${slug(ciclo)}.pdf`;
        doc.save(arquivo);
        if (janela) janela.location.href = String(doc.output('bloburl'));
    } catch (e) {
        console.error(e);
        if (janela) janela.close();
        mostrarToast('Erro ao gerar PDF: ' + (e.message || e), 'error');
    }
}

// Abre o formulário da escola no modo administrador, já com o registro carregado para edição
window.editarRegistroAdmin = (id, escolaId, conferido = false) => {
    if (conferido && !confirm('Este registro já teve aulas conferidas. Ao salvar a edição, o registro é refeito e as aulas voltam a ficar PENDENTES de conferência. Deseja continuar?')) return;
    window.location.href = `dashboard-escola.html?escola=${escolaId}&editar=${id}`;
};

window.cancelarRegistroAdmin = async (id, conferido = false) => {
    if (conferido && !confirm('Este registro já teve aulas conferidas. Ao excluí-lo, essas aulas deixam de contar nos relatórios. Deseja realmente excluí-lo?')) return;
    const motivo = prompt('Motivo da exclusão (obrigatório; ficará no histórico):');
    if (motivo === null) return;
    if (!motivo.trim()) return mostrarToast('Informe o motivo.', 'error');
    const { error } = await window.supabase.rpc('rpc_cancelar_registro', { p_ausencia_id: id, p_motivo: motivo.trim() });
    if (error) return mostrarToast(error.message, 'error');
    mostrarToast('Registro excluído (fica guardado no Histórico).', 'warning');
    carregarRegistrosAdmin();
};

// ===== HISTÓRICO =====
async function carregarHistorico() {
    const tbody = $('tabelaHistorico').querySelector('tbody');
    const [{ data: h, error }, { data: perfis }] = await Promise.all([
        window.supabase.from('historico_registros').select('*').order('em', { ascending: false }).limit(200),
        window.supabase.from('perfis').select('id, nome, tipo')]);
    if (error) { tbody.innerHTML = `<tr><td colspan="6" style="color:#c53030">${esc(error.message)}</td></tr>`; return; }
    if (!h.length) { tbody.innerHTML = '<tr><td colspan="6">Nenhuma alteração registrada ainda.</td></tr>'; return; }

    const nomes = Object.fromEntries((perfis || []).map(p => [p.id, p.tipo === 'admin' ? 'Administrador' : p.nome]));
    const rotulo = { editado: '✏️ Editado', cancelado: '❌ Cancelado', estorno_conferencia: '↩️ Estorno de conferência' };
    const resumo = (r) => {
        const snap = r.acao === 'editado' ? r.detalhes?.antes : r.detalhes;
        if (r.acao === 'estorno_conferencia') {
            const d = r.detalhes?.dias || [];
            return `${d.length} dia(s), ${d.reduce((t, x) => t + x.aulas, 0)} aula(s)`;
        }
        const a = snap?.ausencia, dias = snap?.dias || [];
        return a ? `Ausência ${br(a.data_inicio)}${a.data_fim !== a.data_inicio ? ' a ' + br(a.data_fim) : ''} · ${dias.length} dia(s) · ${dias.reduce((t, x) => t + x.qtd_aulas, 0)} aula(s)` : '-';
    };
    const escNome = Object.fromEntries(escolas.map(e => [e.id, e.nome]));
    tbody.innerHTML = h.map(r => `<tr><td>${dataHora(r.em)}</td><td>${rotulo[r.acao]}</td><td>${esc(escNome[r.escola_id])}</td>
        <td>${esc(nomes[r.usuario] || '-')}</td><td>${esc(r.motivo) || '-'}</td><td>${esc(resumo(r))}</td></tr>`).join('');
}

// ===== BACKUP =====
const TABELAS_BACKUP = [
    ['escolas', ['id']], ['disciplinas', ['id']], ['motivos_ausencia', ['id']], ['professores', ['id']],
    ['professor_categorias', ['professor_id', 'categoria']], ['professor_escolas', ['professor_id', 'escola_id']],
    ['professor_disciplinas', ['professor_id', 'disciplina_id']], ['ausencias', ['id']], ['substituicoes', ['id']],
    ['substituicoes_dias', ['id']], ['historico_registros', ['id']],
    ['ficha100', ['professor_id', 'ano']], ['ficha100_config', ['ano']]
];

async function lerTabela(nome, ordem) {
    let tudo = [], de = 0;
    for (;;) {
        let q = window.supabase.from(nome).select('*');
        ordem.forEach(c => { q = q.order(c); });
        const { data, error } = await q.range(de, de + 999);
        if (error) throw new Error(`${nome}: ${error.message}`);
        tudo = tudo.concat(data);
        if (data.length < 1000) return tudo;
        de += 1000;
    }
}

function baixar(nome, conteudo, tipo) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    a.download = nome; a.click();
    URL.revokeObjectURL(a.href);
}

async function fazerBackup(formato) {
    const st = $('backupStatus');
    const btns = [$('btnBackupJson'), $('btnBackupCsv')];
    btns.forEach(b => b.disabled = true);
    try {
        const tabelas = {};
        for (const [nome, ordem] of TABELAS_BACKUP) {
            st.textContent = `Lendo ${nome}...`;
            tabelas[nome] = await lerTabela(nome, ordem);
        }
        const hoje = new Date().toLocaleDateString('en-CA');

        if (formato === 'json') {
            baixar(`backup_sme_santa_branca_${hoje}.json`,
                JSON.stringify({ gerado_em: new Date().toISOString(), versao: 1, tabelas }, null, 1), 'application/json');
        } else {
            const por = (arr) => Object.fromEntries(arr.map(x => [x.id, x]));
            const esco = por(tabelas.escolas), prof = por(tabelas.professores), disc = por(tabelas.disciplinas);
            const aus = por(tabelas.ausencias), sub = por(tabelas.substituicoes);
            const cel = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
            const cab = ['Data', 'Escola', 'Professor ausente', 'Disciplina', 'Motivo', 'Tipo de substituto', 'Substituto', 'Cargo do gestor', 'Período', 'Aulas', 'Conferido', 'Conferido em', 'Situação do registro', 'Motivo do cancelamento'];
            const linhas = tabelas.substituicoes_dias.map(d => {
                const s = sub[d.substituicao_id] || {}, a = aus[s.ausencia_id] || {};
                return [br(d.data), esco[a.escola_id]?.nome, a.sem_professor ? 'Turma sem professor' : prof[a.professor_titular_id]?.nome,
                    disc[a.disciplina_id]?.nome, a.motivo, s.tipo_substituto, prof[s.professor_substituto_id]?.nome, s.gestor_cargo,
                    d.periodo, d.qtd_aulas, d.pago ? 'Sim' : 'Não', d.pago_em ? dataHora(d.pago_em) : '',
                    a.cancelado ? 'Cancelado' : 'Ativo', a.motivo_cancelamento];
            }).sort((x, y) => String(y[0]).split('/').reverse().join('').localeCompare(String(x[0]).split('/').reverse().join('')));
            baixar(`registros_sme_santa_branca_${hoje}.csv`,
                '\ufeff' + [cab, ...linhas].map(l => l.map(cel).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
        }
        const total = Object.values(tabelas).reduce((t, a) => t + a.length, 0);
        st.textContent = `✅ Backup gerado em ${new Date().toLocaleString('pt-BR')} (${total} linhas).`;
    } catch (e) {
        st.innerHTML = `<span style="color:#c53030">Erro: ${esc(e.message)}</span>`;
    } finally {
        btns.forEach(b => b.disabled = false);
    }
}

window.renomearDisciplina = async (id) => {
    const atual = disciplinas.find(d => d.id === id);
    const nome = prompt('Nome da disciplina:', atual?.nome || '');
    if (nome === null) return;
    if (!nome.trim()) return mostrarToast('O nome não pode ficar em branco.', 'error');
    const { error } = await window.supabase.from('disciplinas').update({ nome: nome.trim() }).eq('id', id);
    if (error) return mostrarToast(error.code === '23505' ? 'Já existe uma disciplina com esse nome.' : error.message, 'error');
    mostrarToast('Disciplina atualizada!');
    await carregarDisciplinas(); renderFormsNovos();
    carregarEventuais(); carregarProfessores();
};
