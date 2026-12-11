// escola.js
let escolaAtualId = null;
let pessoas = []; // professores e gestores desta escola
let editandoId = null; // id do registro em edição
let modoAdmin = false; // true quando o administrador abre a página de uma escola

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hojeISO = () => new Date().toLocaleDateString('en-CA');
const ROTULOS = { efetivo: 'Efetivo', contratado: 'Contratado', gestor: 'Gestor' };

document.addEventListener('DOMContentLoaded', async () => {
    const user = await verificarAutenticacao();
    if (!user) return;
    const perfil = await obterPerfil(user.id);
    const qs = new URLSearchParams(window.location.search);
    if (perfil && perfil.tipo !== 'escola' && qs.get('escola')) {
        // Administrador editando/excluindo um registro de uma escola (inclusive já conferido)
        modoAdmin = true;
        escolaAtualId = parseInt(qs.get('escola'));
        const aviso = document.createElement('div');
        aviso.style.cssText = 'background:#ebf4ff;border:1px solid #90cdf4;border-radius:10px;padding:12px 16px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;';
        aviso.innerHTML = '<span>🛠 <b>Modo administrador:</b> você pode editar e excluir qualquer registro desta escola, mesmo os já conferidos.</span><button type="button" class="btn-secondary" onclick="location.href=\'dashboard-admin.html\'">⬅ Voltar ao painel administrativo</button>';
        document.querySelector('.container').prepend(aviso);
    } else if (perfil?.tipo !== 'escola' || !perfil.escola_id) { window.location.href = 'dashboard-admin.html'; return; }
    else escolaAtualId = perfil.escola_id;

    ligarEventos();
    montarGrade();
    adicionarDia();
    atualizarTela();

    await Promise.all([carregarDadosBase(), carregarAlertas(), carregarListaEventuais(), carregarEventuaisSelect(), carregarRegistros()]);
    if (modoAdmin && qs.get('editar')) iniciarEdicao(parseInt(qs.get('editar')));
});

// ========== DADOS BASE ==========
async function carregarDadosBase() {
    const db = window.supabase;
    const { data: escola } = await db.from('escolas').select('nome').eq('id', escolaAtualId).single();
    if (escola) $('escolaNome').textContent = escola.nome;

    const { data: disc } = await db.from('disciplinas').select('id, nome').eq('ativo', true).order('nome');
    $('ausenciaDisciplina').innerHTML = '<option value="">Selecione...</option>' +
        (disc || []).map(d => `<option value="${d.id}">${esc(d.nome)}</option>`).join('');

    const { data: mot } = await db.from('motivos_ausencia').select('nome').eq('ativo', true).order('nome');
    $('ausenciaMotivo').innerHTML = '<option value="">Selecione...</option>' +
        (mot || []).map(m => `<option>${esc(m.nome)}</option>`).join('');

    await carregarPessoas();
}

async function carregarPessoas() {
    const { data, error } = await window.supabase.from('professores')
        .select('id, nome, tipo_vinculo, cargo_gestor, professor_escolas!inner(escola_id)')
        .eq('professor_escolas.escola_id', escolaAtualId)
        .in('tipo_vinculo', ['efetivo', 'contratado', 'gestor']).eq('ativo', true).order('nome');
    if (error) mostrarToast('Erro ao carregar professores: ' + error.message, 'error');
    pessoas = data || [];

    const titulares = pessoas.filter(p => p.tipo_vinculo !== 'gestor');
    $('profTitular').innerHTML = '<option value="">Selecione...</option>' +
        titulares.map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');

    atualizarTela();
}

// ========== ALERTAS E LISTA DE EVENTUAIS ==========
async function carregarAlertas() {
    const box = $('listaAlertas');
    const { data, error } = await window.supabase.from('vw_alerta_eventuais').select('*').order('dias_trabalhados', { ascending: false });
    if (error) { box.innerHTML = '<p class="alerta-vazio">Erro ao carregar alertas.</p>'; return; }
    if (!data.length) { box.innerHTML = '<p class="alerta-vazio">✅ Nenhum professor com 10 dias ou mais no período.</p>'; return; }
    box.innerHTML = data.map(p => `
        <div class="item-alerta ${p.bloqueado ? 'alerta-15' : 'alerta-10'}">
            <div><div>${esc(p.nome)}</div>
            <div style="font-size:11px;font-weight:normal;margin-top:2px;">${p.bloqueado ? '🚫 BLOQUEADO (15 dias)' : '⚠️ Em monitoramento'}</div></div>
            <div style="text-align:right;"><div style="font-size:18px;">${p.dias_trabalhados}</div><div style="font-size:10px;">dias</div></div>
        </div>`).join('');
}

async function buscarEventuaisBase(categoria, data) {
    const { data: lista, error } = await window.supabase.rpc('rpc_buscar_eventuais',
        { p_escola_id: escolaAtualId, p_categoria: categoria, p_data: data });
    if (!error) return { lista, completo: true };

    // Plano B: lista simples (sem contagem de dias) se a função do banco falhar
    console.error('rpc_buscar_eventuais:', error);
    const r = await window.supabase.from('professores')
        .select('id, nome, telefone, professor_categorias!inner(categoria)')
        .eq('tipo_vinculo', 'eventual').eq('ativo', true)
        .eq('professor_categorias.categoria', categoria).order('nome');
    return {
        lista: (r.data || []).map(p => ({ eventual_id: p.id, nome: p.nome, telefone: p.telefone, dias_trabalhados: 0, aulas_no_dia: 0, bloqueado: false })),
        completo: false
    };
}

const cicloIni = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return (d >= 20 ? new Date(y, m - 1, 20) : new Date(y, m - 2, 20)).toLocaleDateString('en-CA');
};
const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Busca os eventuais. Se a função do banco falhar, usa a lista de alertas (10+ dias) para marcar os bloqueados.
async function buscarEventuais(categoria, data) {
    const r = await buscarEventuaisBase(categoria, data);

    // Plano B: se a função do banco falhou, marca os bloqueados pela lista de alertas
    if (!r.completo && cicloIni(data) === cicloIni(hojeISO())) {
        const { data: al } = await window.supabase.from('vw_alerta_eventuais').select('id, dias_trabalhados, bloqueado');
        const mapa = Object.fromEntries((al || []).map(a => [a.id, a]));
        r.lista.forEach(p => { const a = mapa[p.eventual_id]; if (a) { p.dias_trabalhados = a.dias_trabalhados; p.bloqueado = a.bloqueado; } });
    }

    // Ordem de classificação definida pela SME (sem classificação: no fim, em ordem alfabética)
    const { data: cl } = await window.supabase.from('professor_categorias').select('professor_id, classificacao').eq('categoria', categoria);
    const pos = Object.fromEntries((cl || []).map(c => [c.professor_id, c.classificacao]));
    r.lista.forEach(p => { p.classificacao = pos[p.eventual_id] ?? null; });
    r.lista.sort((a, b) => (a.classificacao ?? 1e9) - (b.classificacao ?? 1e9) || a.nome.localeCompare(b.nome, 'pt-BR'));
    return r;
}

// Lista de eventuais: nome e contato, com busca (cresce sem ocupar a tela)
let listaEventuaisCache = [];
async function carregarListaEventuais() {
    const cat = $('listaCategoria').value;
    $('areaListaEventuais').style.display = cat ? 'block' : 'none';
    $('contaEventuais').textContent = '';
    if (!cat) { listaEventuaisCache = []; return; }   // a lista só aparece depois de escolher a categoria
    $('buscaEventual').value = '';
    $('listaEventuais').innerHTML = '<p class="alerta-vazio">Carregando...</p>';
    const { lista } = await buscarEventuais(cat, hojeISO());
    listaEventuaisCache = lista;
    renderListaEventuais();
}

function renderListaEventuais() {
    const box = $('listaEventuais');
    const termo = norm($('buscaEventual').value.trim());
    const lista = listaEventuaisCache.filter(p => !termo || norm(p.nome).includes(termo));
    $('contaEventuais').textContent = `(${listaEventuaisCache.length})`;
    if (!lista.length) { box.innerHTML = `<p class="alerta-vazio">${termo ? 'Nenhum nome encontrado.' : 'Nenhum eventual nesta categoria.'}</p>`; return; }
    box.innerHTML = lista.map(p => {
        const num = (p.telefone || '').replace(/\D/g, '');
        const tel = num ? `<a class="ev-tel" href="https://wa.me/55${num}" target="_blank">${esc(p.telefone)}</a>` : '<span class="ev-tel" style="color:#a0aec0">sem contato</span>';
        return `<div class="ev-item"><div class="ev-nome">${p.classificacao ? `<span style="color:#667eea">${p.classificacao}º</span> ` : ''}${esc(p.nome)}${p.bloqueado ? ' <span title="Bloqueado: 15 dias no período">🚫</span>' : ''}</div>${tel}</div>`;
    }).join('');
}

// Preenche o select do eventual (só o nome é registrado, não o telefone)
async function carregarEventuaisSelect() {
    const sel = $('profEventual');
    const atual = sel.value;
    sel.innerHTML = '<option value="">Carregando...</option>';
    const { lista, completo } = await buscarEventuais($('eventualCategoria').value, $('ausenciaIni').value || hojeISO());

    if (!lista.length) { sel.innerHTML = '<option value="">Nenhum eventual nesta categoria</option>'; return; }
    sel.innerHTML = '<option value="">Selecione o eventual...</option>';
    lista.forEach(p => {
        const o = document.createElement('option');
        o.value = p.eventual_id;
        let t = (p.classificacao ? `${p.classificacao}º — ` : '') + p.nome;
        if (p.bloqueado) { t += ` 🚫 BLOQUEADO (${p.dias_trabalhados} dias)`; o.disabled = true; }
        else {
            if (p.dias_trabalhados >= 10) t += ` — ${p.dias_trabalhados} dias no período`;
            if (p.aulas_no_dia > 0) t += ` — ${p.aulas_no_dia} aulas nesta data`;
            if (p.aulas_no_dia >= 10) o.disabled = true;
        }
        o.textContent = t;
        sel.appendChild(o);
    });
    if (atual) sel.value = atual;
}

// ========== COMPORTAMENTO DA TELA ==========
function atualizarTela() {
    const semProf = $('ausenciaTipo').value === 'sem_professor';
    $('divProfTitular').style.display = semProf ? 'none' : 'block';
    $('profTitular').required = !semProf;

    const houve = $('houveSubstituto').value === 'sim';
    $('blocoSubstituto').style.display = houve ? 'block' : 'none';
    $('divJustificativa').style.display = houve ? 'none' : 'block';
    $('justificativa').required = !houve;

    const [tipo] = $('tipoSubstituto').value.split('|');
    const eventual = tipo === 'eventual';
    $('areaEventual').style.display = eventual ? 'block' : 'none';
    $('areaOutros').style.display = eventual ? 'none' : 'block';
    $('profEventual').required = houve && eventual;
    $('profOutros').required = houve && !eventual;

    if (!eventual) {
        const cargoSel = $('tipoSubstituto').value.split('|')[1];
        const lista = pessoas.filter(p => p.tipo_vinculo === tipo && (tipo !== 'gestor' || !p.cargo_gestor || p.cargo_gestor === cargoSel));
        $('rotuloOutros').textContent = tipo === 'gestor' ? 'Nome do Gestor:' : `Nome do Professor ${ROTULOS[tipo]}:`;
        const atual = $('profOutros').value;
        $('profOutros').innerHTML = '<option value="">Selecione...</option>' +
            lista.map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');
        if (lista.some(p => String(p.id) === atual)) $('profOutros').value = atual;
        if (!lista.length) $('profOutros').innerHTML = `<option value="">Nenhum cadastrado — peça à SME para vincular à escola</option>`;
    }
}

function ligarEventos() {
    ['ausenciaTipo', 'houveSubstituto', 'tipoSubstituto'].forEach(id => $(id).addEventListener('change', atualizarTela));
    $('eventualCategoria').addEventListener('change', carregarEventuaisSelect);
    $('listaCategoria').addEventListener('change', carregarListaEventuais);
    $('buscaEventual').addEventListener('input', renderListaEventuais);
    $('ausenciaCategoria').addEventListener('change', () => { $('eventualCategoria').value = $('ausenciaCategoria').value; carregarEventuaisSelect(); });

    $('ausenciaIni').addEventListener('change', () => {
        if (!$('ausenciaFim').value || $('ausenciaFim').value < $('ausenciaIni').value) $('ausenciaFim').value = $('ausenciaIni').value;
        const linhas = document.querySelectorAll('#listaDias .dia-container');
        if (linhas.length === 1 && !linhas[0].querySelector('.dia-data').value) linhas[0].querySelector('.dia-data').value = $('ausenciaIni').value;
        carregarEventuaisSelect();
    });

    $('btnAddDia').addEventListener('click', () => adicionarDia());
    $('btnGerarDias').addEventListener('click', gerarDias);
    $('btnCancelarEdicao').addEventListener('click', () => sairEdicao(true));
    $('formRegistro').addEventListener('submit', salvarRegistro);
}

// ========== DIAS (vários períodos no mesmo dia) ==========
function adicionarDia(data = '', m = '', t = '', n = '') {
    const div = document.createElement('div');
    div.className = 'dia-container';
    div.innerHTML = `
        <div><label>Data</label><input type="date" class="dia-data" value="${data}"></div>
        <div><label>Aulas Manhã</label><input type="number" class="dia-m" min="0" max="10" value="${m}"></div>
        <div><label>Aulas Tarde</label><input type="number" class="dia-t" min="0" max="10" value="${t}"></div>
        <div><label>Aulas Noite</label><input type="number" class="dia-n" min="0" max="10" value="${n}"></div>
        <button type="button" class="btn-remover-dia" title="Remover dia">X</button>`;
    div.querySelector('.btn-remover-dia').addEventListener('click', () => div.remove());
    $('listaDias').appendChild(div);
}

const DIAS_SEMANA = [[1, 'Segunda'], [2, 'Terça'], [3, 'Quarta'], [4, 'Quinta'], [5, 'Sexta']];

function montarGrade() {
    const campo = (cls, d) => `<input type="number" min="0" max="10" class="${cls}" data-dow="${d}" placeholder="aulas">`;
    $('gradeSemana').innerHTML =
        '<div class="semana-linha" style="font-size:12px;font-weight:600;color:#4a5568"><span>Dia da semana</span><span>Manhã</span><span>Tarde</span><span>Noite</span></div>' +
        DIAS_SEMANA.map(([d, nome]) => `<div class="semana-linha"><span>${nome}</span>${campo('sem-m', d)}${campo('sem-t', d)}${campo('sem-n', d)}</div>`).join('');
}

function gerarDias() {
    const ini = $('ausenciaIni').value, fim = $('ausenciaFim').value;
    if (!ini || !fim) return mostrarToast('Preencha primeiro as datas da ausência.', 'warning');
    if (fim < ini) return mostrarToast('A data final é anterior à inicial.', 'warning');

    const grade = {};
    DIAS_SEMANA.forEach(([d]) => {
        const q = (cls) => parseInt(document.querySelector(`.${cls}[data-dow="${d}"]`).value) || 0;
        grade[d] = [q('sem-m'), q('sem-t'), q('sem-n')];
    });
    if (!Object.values(grade).some(g => g.some(x => x > 0))) return mostrarToast('Informe as aulas de ao menos um dia da semana.', 'warning');

    const cur = new Date(ini + 'T12:00:00'), end = new Date(fim + 'T12:00:00');
    $('listaDias').innerHTML = '';
    let qtd = 0;
    while (cur <= end && qtd < 120) {
        const g = grade[cur.getDay()];
        if (g && g.some(x => x > 0)) { adicionarDia(cur.toLocaleDateString('en-CA'), g[0] || '', g[1] || '', g[2] || ''); qtd++; }
        cur.setDate(cur.getDate() + 1);
    }
    if (!qtd) { adicionarDia(); return mostrarToast('Nenhum dia do período cai nos dias da semana informados.', 'warning'); }
    const aviso = ($('tipoSubstituto').value === 'eventual' && qtd > 15) ? ' Atenção: o eventual não pode passar de 15 dias no período de 20 a 19.' : '';
    mostrarToast(`${qtd} dias gerados. Remova feriados com o X.${aviso}`, aviso ? 'warning' : 'success');
}

// ========== SALVAR ==========
async function salvarRegistro(e) {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = 'Salvando...';

    try {
        const semProf = $('ausenciaTipo').value === 'sem_professor';
        const houve = $('houveSubstituto').value === 'sim';
        if ($('ausenciaFim').value < $('ausenciaIni').value) throw new Error('A data final da ausência é anterior à inicial.');

        const [tipo, cargo] = $('tipoSubstituto').value.split('|');
        let subId = null, dias = [];

        if (houve) {
            subId = tipo === 'eventual' ? $('profEventual').value : $('profOutros').value;
            if (!subId) throw new Error('Selecione o nome do substituto.');

            const datas = new Set();
            document.querySelectorAll('#listaDias .dia-container').forEach(div => {
                const data = div.querySelector('.dia-data').value;
                if (!data) throw new Error('Preencha a data de todos os dias.');
                if (datas.has(data)) throw new Error(`A data ${data.split('-').reverse().join('/')} está repetida. Use uma única linha por dia.`);
                datas.add(data);
                let total = 0;
                [['Manhã', '.dia-m'], ['Tarde', '.dia-t'], ['Noite', '.dia-n']].forEach(([periodo, cls]) => {
                    const q = parseInt(div.querySelector(cls).value) || 0;
                    if (q > 0) { dias.push({ data, qtd_aulas: q, periodo }); total += q; }
                });
                if (total === 0) throw new Error('Informe as aulas de ao menos um período em cada dia.');
                if (tipo === 'eventual' && total > 10) throw new Error('O eventual não pode dar mais de 10 aulas por dia.');
            });
            if (!dias.length) throw new Error('Adicione ao menos um dia.');
        }

        const params = {
            p_escola_id: escolaAtualId,
            p_ausencia: {
                professor_titular_id: semProf ? '' : $('profTitular').value,
                sem_professor: semProf,
                categoria: $('ausenciaCategoria').value,
                disciplina_id: $('ausenciaDisciplina').value,
                data_inicio: $('ausenciaIni').value,
                data_fim: $('ausenciaFim').value,
                qtd_aulas_total: $('ausenciaQtdAulas').value,
                motivo: $('ausenciaMotivo').value,
                categoria_eventual: (houve && tipo === 'eventual') ? $('eventualCategoria').value : ''
            },
            p_houve: houve,
            p_justificativa: houve ? null : $('justificativa').value,
            p_tipo_substituto: houve ? tipo : 'eventual',
            p_professor_substituto_id: subId ? parseInt(subId) : null,
            p_gestor_cargo: tipo === 'gestor' ? cargo : null,
            p_dias: dias
        };
        const { error } = editandoId
            ? await window.supabase.rpc('rpc_editar_registro', { p_ausencia_id: editandoId, ...params })
            : await window.supabase.rpc('rpc_registrar_substituicao', params);
        if (error) throw new Error(error.message);

        mostrarToast(editandoId ? '✅ Registro atualizado!' : '✅ Registro salvo com sucesso!', 'success');
        sairEdicao(false);
        carregarRegistros();
        $('formRegistro').reset();
        $('listaDias').innerHTML = '';
        adicionarDia();
        atualizarTela();
        carregarAlertas();
        carregarEventuaisSelect();
    } catch (err) {
        console.error(err);
        mostrarToast(err.message, 'error');
    } finally {
        btn.disabled = false; btn.textContent = editandoId ? '💾 Salvar alterações' : '✅ Salvar Registro Completo';
    }
}


// ========== MEUS REGISTROS: EDITAR E CANCELAR ==========
const brData = (d) => d ? d.split('-').reverse().join('/') : '-';

// Ciclo de pagamento (20 a 19) que contém a data informada (AAAA-MM-DD)
function cicloDe(dataISO) {
    const [y, m, d] = dataISO.split('-').map(Number);
    const fmt = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    const mesIni = d >= 20 ? m - 1 : m - 2; // índice (0-11) do mês do dia 20 inicial
    return { ini: fmt(new Date(y, mesIni, 20)), fim: fmt(new Date(y, mesIni + 1, 19)) };
}

async function carregarRegistros() {
    const tbody = $('tabelaRegistros').querySelector('tbody');
    const { data, error } = await window.supabase.from('ausencias').select(`
        id, data_inicio, data_fim, motivo, houve_substituto, sem_professor,
        professores:professor_titular_id(nome),
        substituicoes(tipo_substituto, gestor_cargo, professor_substituto_id, professores:professor_substituto_id(nome), substituicoes_dias(qtd_aulas, pago))`)
        .eq('escola_id', escolaAtualId).eq('cancelado', false)
        .order('data_inicio', { ascending: false }).limit(40);

    if (error) { tbody.innerHTML = `<tr><td colspan="7" style="color:#c53030">${esc(error.message)}</td></tr>`; return; }
    if (!data.length) { tbody.innerHTML = '<tr><td colspan="7">Nenhum registro ainda.</td></tr>'; return; }

    tbody.innerHTML = data.map(a => {
        const sub = a.substituicoes?.[0];
        const dias = sub?.substituicoes_dias || [];
        const aulas = dias.reduce((t, d) => t + d.qtd_aulas, 0);
        const pagos = dias.filter(d => d.pago).length;
        let nomeSub = esc(sub?.professores?.nome);
        if (a.houve_substituto && sub?.tipo_substituto === 'eventual' && sub.professor_substituto_id) {
            const ciclo = cicloDe(a.data_inicio);
            const url = `relatorio.html?prof=${sub.professor_substituto_id}&ini=${ciclo.ini}&fim=${ciclo.fim}`;
            nomeSub = `<a href="${url}" title="Abrir a Ficha Individual (${brData(ciclo.ini)} a ${brData(ciclo.fim)})" style="color:#667eea;font-weight:600;text-decoration:underline;">${nomeSub}</a>`;
        }
        const quem = !a.houve_substituto ? '<i>Sem substituto</i>'
            : `${nomeSub} <small>(${sub?.tipo_substituto === 'gestor' ? 'Gestor ' + esc((sub.gestor_cargo || '').replace('Diretor ', '')) : sub?.tipo_substituto})</small>`;
        const per = a.data_inicio === a.data_fim ? brData(a.data_inicio) : `${brData(a.data_inicio)} a ${brData(a.data_fim)}`;
        const botoes = `<button type="button" class="btn-secondary" onclick="iniciarEdicao(${a.id})">Editar</button>
               <button type="button" class="btn-danger" onclick="cancelarRegistro(${a.id}, ${pagos ? 'true' : 'false'})">Excluir</button>`;
        const acoes = !pagos ? botoes
            : modoAdmin ? '<span title="Já conferido pela SME">🔒</span> ' + botoes
            : '<span title="Já conferido pela SME. Somente o administrador pode alterar.">🔒</span>';
        return `<tr><td>${per}</td><td>${a.sem_professor ? '<i>Turma sem professor</i>' : esc(a.professores?.nome)}</td>
            <td>${esc(a.motivo)}</td><td>${quem}</td><td>${aulas || '-'}</td>
            <td>${pagos ? (pagos === dias.length ? '🔒 Conferido' : '🔒 Parcial') : '—'}</td>
            <td style="white-space:nowrap">${acoes}</td></tr>`;
    }).join('');
}

window.cancelarRegistro = async (id, conferido = false) => {
    if (conferido && !confirm('Este registro já teve aulas conferidas. Deseja realmente excluí-lo?')) return;
    const motivo = prompt('Motivo da exclusão (obrigatório; ficará no histórico):');
    if (motivo === null) return;
    if (!motivo.trim()) return mostrarToast('Informe o motivo da exclusão.', 'error');
    const { error } = await window.supabase.rpc('rpc_cancelar_registro', { p_ausencia_id: id, p_motivo: motivo.trim() });
    if (error) return mostrarToast(error.message, 'error');
    if (editandoId === id) sairEdicao(true);
    mostrarToast('Registro excluído (fica guardado no histórico).', 'warning');
    carregarRegistros(); carregarAlertas(); carregarEventuaisSelect();
};

function sairEdicao(reset = true) {
    editandoId = null;
    $('avisoEdicao').style.display = 'none';
    document.querySelector('#formRegistro button[type="submit"]').textContent = '✅ Salvar Registro Completo';
    if (reset) {
        $('formRegistro').reset();
        $('listaDias').innerHTML = '';
        adicionarDia();
        atualizarTela();
    }
}

window.iniciarEdicao = async (id) => {
    const { data: a, error } = await window.supabase.from('ausencias').select(
        '*, substituicoes(*, professores:professor_substituto_id(nome), substituicoes_dias(*))').eq('id', id).single();
    if (error) return mostrarToast(error.message, 'error');
    const sub = a.substituicoes?.[0];

    $('ausenciaTipo').value = a.sem_professor ? 'sem_professor' : 'professor';
    $('profTitular').value = a.professor_titular_id || '';
    $('ausenciaCategoria').value = a.categoria;
    $('ausenciaDisciplina').value = a.disciplina_id || '';
    $('ausenciaIni').value = a.data_inicio;
    $('ausenciaFim').value = a.data_fim;
    $('ausenciaMotivo').value = a.motivo;
    $('ausenciaQtdAulas').value = a.qtd_aulas_total ?? '';
    $('houveSubstituto').value = a.houve_substituto ? 'sim' : 'nao';
    $('justificativa').value = a.justificativa_sem_substituto || '';

    if (sub) {
        const t = sub.tipo_substituto === 'efetivo_contratado' ? 'efetivo' : sub.tipo_substituto;
        $('tipoSubstituto').value = t === 'gestor' ? 'gestor|' + (sub.gestor_cargo || 'Outro') : t;
    }
    atualizarTela();

    if (sub && sub.tipo_substituto === 'eventual') {
        $('eventualCategoria').value = sub.categoria_eventual || a.categoria;
        await carregarEventuaisSelect();
        const sel = $('profEventual');
        let op = [...sel.options].find(o => o.value == sub.professor_substituto_id);
        if (!op) { op = new Option(sub.professores?.nome || 'Eventual atual', sub.professor_substituto_id); sel.add(op); }
        op.disabled = false; // o próprio registro conta nos limites; o banco revalida ao salvar
        sel.value = sub.professor_substituto_id;
    } else if (sub) {
        $('profOutros').value = sub.professor_substituto_id;
    }

    // dias: uma linha por data, com as aulas de cada período
    const porData = {};
    (sub?.substituicoes_dias || []).forEach(d => {
        porData[d.data] = porData[d.data] || { Manhã: '', Tarde: '', Noite: '' };
        porData[d.data][d.periodo] = d.qtd_aulas;
    });
    $('listaDias').innerHTML = '';
    Object.keys(porData).sort().forEach(d => adicionarDia(d, porData[d].Manhã, porData[d].Tarde, porData[d].Noite));
    if (!Object.keys(porData).length) adicionarDia(a.data_inicio);

    editandoId = id;
    $('avisoEdicao').style.display = 'block';
    document.querySelector('#formRegistro button[type="submit"]').textContent = '💾 Salvar alterações';
    $('formRegistro').scrollIntoView({ behavior: 'smooth', block: 'start' });
};

// ========== PRAZO DE REGISTRO (5 dias úteis) ==========
// Data mais antiga em que ainda se pode registrar: hoje menos 5 dias úteis (segunda a sexta).
function dataLimiteRegistro(hoje = new Date(), dias = 5) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
    let contados = 0;
    while (contados < dias) {
        d.setDate(d.getDate() - 1);
        const dow = d.getDay();
        if (dow !== 0 && dow !== 6) contados++;
    }
    return d;
}
(function mostrarPrazoRegistro() {
    const el = document.getElementById('dataLimiteRegistro');
    if (el) el.textContent = dataLimiteRegistro().toLocaleDateString('pt-BR');
})();<!DOCTYPE html>
<html lang="pt-br">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Painel da Escola - SME Santa Branca</title>
    <link rel="stylesheet" href="style.css?v=7">
    <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
    <style>
        .layout-escola { display: flex; gap: 20px; align-items: flex-start; }
        .coluna-principal { flex: 1; min-width: 0; }
        .coluna-alertas { width: 300px; position: sticky; top: 20px; }
        .card-alertas { background: #fff; border-radius: 15px; box-shadow: 0 4px 15px rgba(0,0,0,0.1); overflow: hidden; }
        .card-alertas h3 { background: #2d3748; color: white; padding: 15px; font-size: 16px; margin: 0; text-align: center; }
        .lista-alertas { max-height: 400px; overflow-y: auto; padding: 10px; }
        .item-alerta { display: flex; justify-content: space-between; padding: 10px; margin-bottom: 8px; border-radius: 8px; font-weight: 600; font-size: 14px; }
        .alerta-15 { background: #fed7d7; color: #9b2c2c; border-left: 4px solid #f56565; }
        .alerta-10 { background: #feebc8; color: #9c4221; border-left: 4px solid #ed8936; }
        .alerta-vazio { text-align: center; color: #718096; font-size: 13px; padding: 20px 0; }
        summary::-webkit-details-marker { display: none; }
        .ev-item { padding: 8px 12px; border-bottom: 1px solid #edf2f7; }
        .ev-item:last-child { border-bottom: none; }
        .ev-nome { font-size: 13px; font-weight: 600; color: #2d3748; line-height: 1.25; }
        .ev-tel { font-size: 12px; }
        .secao { font-size: 16px; color: #4a5568; margin: 25px 0 10px; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; }
        .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .dia-container { background: #f7fafc; padding: 10px; border-radius: 8px; margin-bottom: 10px; border: 1px solid #e2e8f0; display: grid; grid-template-columns: 150px 72px 72px 72px auto; justify-content: start; gap: 8px; align-items: end; }
        .dia-container label { font-size: 11px; margin: 0 0 3px; }
        .btn-remover-dia { background: #f56565; color: white; border: none; padding: 10px 12px; border-radius: 6px; cursor: pointer; }
        .linha-gerar { display: flex; gap: 8px; flex-wrap: wrap; align-items: end; background: #ebf4ff; padding: 10px; border-radius: 8px; margin-bottom: 10px; }
        .linha-gerar > div { flex: 1; min-width: 90px; }
        .linha-gerar label { font-size: 11px; margin: 0 0 3px; }
        .semana-linha { display: grid; grid-template-columns: 100px 72px 72px 72px; justify-content: start; gap: 8px; margin-bottom: 6px; align-items: center; font-size: 14px; }
        /* Destaque: eventuais com 10 dias ou mais (faixa no topo) */
        .card-destaque { margin-bottom: 20px; border: 1px solid #f3d5c4; box-shadow: 0 4px 14px rgba(0,0,0,.08); }
        .card-destaque h3 { background: #fdf0e8; color: #9c5a3c; border-bottom: 1px solid #f3d5c4; font-size: 18px; padding: 14px; }
        .card-destaque .lista-alertas { max-height: 230px; display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 8px; padding: 12px; }
        .card-destaque .item-alerta { margin-bottom: 0; font-size: 15px; }
        .card-destaque .alerta-vazio { grid-column: 1 / -1; }
        .semana-linha input, .dia-container input[type=number] { width: 72px; padding: 5px 8px !important; text-align: center; }
        .semana-linha input::placeholder { font-size: 11px; }
        /* Formulário compacto */
        .grid-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0 12px; }
        .linha-sub { display: grid; grid-template-columns: minmax(190px, 1fr) 2fr; gap: 0 12px; align-items: start; }
        #formRegistro .form-group { margin-bottom: 8px; }
        #formRegistro label { font-size: 13px; margin-bottom: 3px; }
        #formRegistro input, #formRegistro select { padding: 8px 10px; font-size: 14px; }
        #formRegistro .secao { margin: 12px 0 8px; font-size: 15px; }
        @media (max-width: 900px) { .linha-sub { grid-template-columns: 1fr; } }
        @media (max-width: 900px) { .layout-escola { flex-direction: column; } .coluna-alertas { width: 100%; position: static; } .grid2 { grid-template-columns: 1fr; } }
        @media (max-width: 600px) { .dia-container { grid-template-columns: 1fr 1fr; } .semana-linha input, .dia-container input[type=number] { width: 100%; } }
    </style>
</head>
<body class="dashboard-body">
    <header class="main-header">
        <div class="header-content">
            <div class="header-logo">
                <img src="Santa Branca Logo.png" alt="Logo" onerror="this.style.display='none'">
                <div>
                    <h1>Painel da Escola</h1>
                    <p id="escolaNome">Carregando...</p>
                </div>
            </div>
            <div class="user-info">
                <button class="btn-secondary" onclick="location.href='relatorio.html'">📄 Relatórios</button>
                <button class="btn-secondary" onclick="alterarSenha()">🔑 Alterar senha</button>
                <button class="btn-logout" onclick="fazerLogout()">Sair</button>
            </div>
        </div>
    </header>

    <div class="container">
        <div class="card-alertas card-destaque">
            <h3>⚠️ Eventuais com 10 dias ou mais trabalhados</h3>
            <div class="lista-alertas" id="listaAlertas"><p class="alerta-vazio">Carregando...</p></div>
        </div>

        <div class="layout-escola">

            <!-- COLUNA ESQUERDA -->
            <div class="coluna-alertas">
                <div class="card-alertas">
                    <h3>📞 Lista de Eventuais <span id="contaEventuais" style="font-weight:normal;font-size:13px;opacity:.8;"></span></h3>
                    <div style="padding: 10px;">
                        <select id="listaCategoria">
                            <option value="">Selecione a categoria para ver a lista...</option>
                            <option>PEB I</option><option>PEB II</option><option>PEB III</option>
                        </select>
                    </div>
                    <div id="areaListaEventuais" style="display:none;">
                        <div style="padding: 0 10px;"><input type="text" id="buscaEventual" placeholder="🔍 Buscar nome..."></div>
                        <small style="display:block;padding:8px 12px 0;color:#718096;font-size:11px;">Chame seguindo a ordem de classificação (1º, 2º...). 🚫 = bloqueado (15 dias).</small>
                        <div class="lista-alertas" id="listaEventuais" style="max-height:340px;padding:6px 0 0;"></div>
                    </div>
                </div>
            </div>

            <!-- COLUNA DIREITA -->
            <div class="coluna-principal">
                <div class="card">
                    <h2>📝 Registrar Ausência e Substituição</h2>
                    <div style="background:#fffaf0;border:1px solid #f6ad55;border-left:5px solid #ed8936;border-radius:8px;padding:12px 14px;margin-bottom:15px;color:#7b341e;font-size:14px;">
                        ⏰ <b>Atenção ao prazo:</b> o registro da ausência e da substituição deve ser feito em até <b>5 dias úteis</b> após a ocorrência.
                    </div>
                    <form id="formRegistro">
                        <div id="avisoEdicao" style="display:none;background:#fefcbf;border:1px solid #ecc94b;border-radius:8px;padding:12px;margin-bottom:15px;">
                            ✏️ <b>Editando um registro.</b> Confira os dados e salve; o registro anterior fica guardado no histórico.
                            <button type="button" class="btn-secondary" id="btnCancelarEdicao" style="margin-left:10px;padding:6px 12px;">Cancelar edição</button>
                        </div>

                        <h3 class="secao" style="margin-top:15px">1. Dados da Ausência</h3>
                        <div class="grid-form">
                            <div class="form-group">
                                <label>Tipo de Ausência:</label>
                                <select id="ausenciaTipo">
                                    <option value="professor">Professor Específico</option>
                                    <option value="sem_professor">Turma sem Professor</option>
                                </select>
                            </div>
                            <div class="form-group" id="divProfTitular">
                                <label>Professor Ausente:</label>
                                <select id="profTitular" required><option value="">Carregando...</option></select>
                            </div>
                            <div class="form-group">
                                <label>Categoria:</label>
                                <select id="ausenciaCategoria" required>
                                    <option value="PEB I">PEB I</option><option value="PEB II">PEB II</option><option value="PEB III">PEB III</option>
                                </select>
                            </div>
                            <div class="form-group">
                                <label>Disciplina:</label>
                                <select id="ausenciaDisciplina" required><option value="">Carregando...</option></select>
                            </div>
                        </div>
                        <div class="grid-form">
                            <div class="form-group">
                                <label>Data inicial:</label>
                                <input type="date" id="ausenciaIni" required>
                            </div>
                            <div class="form-group">
                                <label title="Se a ausência for de 1 dia, use a mesma data da inicial">Data final:</label>
                                <input type="date" id="ausenciaFim" required>
                            </div>
                            <div class="form-group">
                                <label>Motivo:</label>
                                <select id="ausenciaMotivo" required><option value="">Carregando...</option></select>
                            </div>
                            <input type="number" id="ausenciaQtdAulas" min="1" hidden>
                            <div class="form-group">
                                <label>Houve substituto?</label>
                                <select id="houveSubstituto">
                                    <option value="sim">Sim</option>
                                    <option value="nao">Não</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-group" id="divJustificativa" style="display:none">
                            <label>Por que não houve substituto?</label>
                            <textarea id="justificativa" rows="2" style="width:100%;padding:10px;border:2px solid #e2e8f0;border-radius:8px;font:inherit"></textarea>
                        </div>

                        <div id="blocoSubstituto">
                            <h3 class="secao">2. Dados do Substituto</h3>
                            <div class="linha-sub">
                            <div class="form-group">
                                <label>Tipo de Substituto:</label>
                                <select id="tipoSubstituto">
                                    <option value="eventual">Professor Eventual</option>
                                    <option value="efetivo">Professor Efetivo</option>
                                    <option value="contratado">Professor Contratado</option>
                                    <option value="gestor|Diretor Administrativo">Gestor (Administrativo)</option>
                                    <option value="gestor|Vice Diretor">Gestor (Vice Diretor)</option>
                                    <option value="gestor|Diretor Pedagógico">Gestor (Pedagógico)</option>
                                    <option value="gestor|Mediador">Gestor (Mediador)</option>
                                    <option value="gestor|Outro">Gestor (Outro)</option>
                                </select>
                            </div>

                            <div id="areaEventual">
                                <div class="grid2">
                                    <div class="form-group">
                                        <label>Categoria:</label>
                                        <select id="eventualCategoria"><option>PEB I</option><option>PEB II</option><option>PEB III</option></select>
                                    </div>
                                    <div class="form-group">
                                        <label>Nome do eventual:</label>
                                        <select id="profEventual"><option value="">Carregando...</option></select>
                                    </div>
                                </div>
                            </div>

                            <div id="areaOutros" style="display:none">
                                <div class="form-group">
                                    <label id="rotuloOutros">Nome:</label>
                                    <select id="profOutros"><option value="">Selecione...</option></select>
                                </div>
                            </div>
                            </div>
                            <small style="color:#718096;display:block;margin:-2px 0 6px;">Para eventuais, os dias já trabalhados e as aulas no dia consideram a data inicial da ausência.</small>

                            <h3 class="secao">3. Dias e Aulas Dadas</h3>
                            <p style="font-size:13px;color:#4a5568;margin-bottom:8px;">Informe as aulas que o professor substituído dá em cada dia da semana (deixe em branco os dias sem aula). O sistema cria os dias dentro do período da ausência.</p>
                            <div id="gradeSemana"></div>
                            <button type="button" class="btn-secondary" id="btnGerarDias" style="margin:8px 0 14px">📅 Gerar dias conforme a semana</button>
                            <div id="listaDias"></div>
                            <button type="button" class="btn-secondary" id="btnAddDia">+ Adicionar Dia</button>
                            <small style="display:block;color:#718096;margin-top:8px;">Em cada dia, preencha as aulas só nos períodos em que o professor atuou (máximo de 10 aulas por dia).</small>
                        </div>

                        <br>
                        <button type="submit" class="btn-primary" style="width:100%;font-size:18px;padding:15px;">✅ Salvar Registro Completo</button>
                    </form>
                </div>

                <div class="card">
                    <h2>🗂 Meus Registros Recentes</h2>
                    <small style="color:#718096;display:block;margin-bottom:10px;">Mostra os 40 mais recentes. Você pode editar ou excluir enquanto o registro não for conferido. Depois de conferido (🔒), somente o administrador pode alterar.</small>
                    <div class="table-container"><table class="data-table" id="tabelaRegistros">
                        <thead><tr><th>Período</th><th>Prof. ausente</th><th>Motivo</th><th>Substituto</th><th>Aulas</th><th>Situação</th><th></th></tr></thead>
                        <tbody></tbody>
                    </table></div>
                </div>
            </div>
        </div>
    </div>

    <script src="supabase-client.js?v=7"></script>
    <script src="auth.js?v=7"></script>
    <script src="escola.js?v=9"></script>
</body>
</html>
