// escola.js
let escolaAtualId = null;
let pessoas = []; // professores e gestores desta escola

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hojeISO = () => new Date().toLocaleDateString('en-CA');
const ROTULOS = { efetivo: 'Efetivo', contratado: 'Contratado', gestor: 'Gestor' };

document.addEventListener('DOMContentLoaded', async () => {
    const user = await verificarAutenticacao();
    if (!user) return;
    const perfil = await obterPerfil(user.id);
    if (perfil?.tipo !== 'escola' || !perfil.escola_id) { window.location.href = 'dashboard-admin.html'; return; }
    escolaAtualId = perfil.escola_id;

    ligarEventos();
    montarGrade();
    adicionarDia();
    atualizarTela();

    await Promise.all([carregarDadosBase(), carregarAlertas(), carregarListaEventuais(), carregarEventuaisSelect()]);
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

async function buscarEventuais(categoria, data) {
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

async function carregarListaEventuais() {
    const box = $('listaEventuais');
    const { lista } = await buscarEventuais($('listaCategoria').value, hojeISO());
    if (!lista.length) { box.innerHTML = '<p class="alerta-vazio">Nenhum eventual nesta categoria.</p>'; return; }
    box.innerHTML = lista.map(p => {
        const num = (p.telefone || '').replace(/\D/g, '');
        const tel = num ? `<a href="https://wa.me/55${num}" target="_blank">${esc(p.telefone)}</a>` : 'sem contato';
        return `<div class="item-alerta" style="background:#f7fafc;color:#2d3748;border-left:4px solid ${p.bloqueado ? '#f56565' : '#48bb78'}">
            <div><div>${esc(p.nome)}</div><div style="font-size:12px;font-weight:normal">${tel}</div></div>
            <div style="text-align:right;font-size:11px;font-weight:normal">${p.bloqueado ? '🚫 bloqueado' : p.dias_trabalhados + ' dias'}</div></div>`;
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
        let t = p.nome;
        if (completo) {
            if (p.bloqueado) { t += ` 🚫 BLOQUEADO (${p.dias_trabalhados} dias)`; o.disabled = true; }
            else {
                t += ` — ${p.dias_trabalhados} dias no período`;
                if (p.aulas_no_dia > 0) t += ` — ${p.aulas_no_dia} aulas nesta data`;
                if (p.aulas_no_dia >= 10) o.disabled = true;
            }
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
    $('ausenciaCategoria').addEventListener('change', () => { $('eventualCategoria').value = $('ausenciaCategoria').value; carregarEventuaisSelect(); });

    $('ausenciaIni').addEventListener('change', () => {
        if (!$('ausenciaFim').value || $('ausenciaFim').value < $('ausenciaIni').value) $('ausenciaFim').value = $('ausenciaIni').value;
        const linhas = document.querySelectorAll('#listaDias .dia-container');
        if (linhas.length === 1 && !linhas[0].querySelector('.dia-data').value) linhas[0].querySelector('.dia-data').value = $('ausenciaIni').value;
        carregarEventuaisSelect();
    });

    $('btnAddDia').addEventListener('click', () => adicionarDia());
    $('btnGerarDias').addEventListener('click', gerarDias);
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

const DIAS_SEMANA = [[1, 'Segunda'], [2, 'Terça'], [3, 'Quarta'], [4, 'Quinta'], [5, 'Sexta'], [6, 'Sábado']];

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

        const { error } = await window.supabase.rpc('rpc_registrar_substituicao', {
            p_escola_id: escolaAtualId,
            p_ausencia: {
                professor_titular_id: semProf ? '' : $('profTitular').value,
                sem_professor: semProf,
                categoria: $('ausenciaCategoria').value,
                disciplina_id: $('ausenciaDisciplina').value,
                data_inicio: $('ausenciaIni').value,
                data_fim: $('ausenciaFim').value,
                qtd_aulas_total: $('ausenciaQtdAulas').value,
                motivo: $('ausenciaMotivo').value
            },
            p_houve: houve,
            p_justificativa: houve ? null : $('justificativa').value,
            p_tipo_substituto: houve ? tipo : 'eventual',
            p_professor_substituto_id: subId ? parseInt(subId) : null,
            p_gestor_cargo: tipo === 'gestor' ? cargo : null,
            p_dias: dias
        });
        if (error) throw new Error(error.message);

        mostrarToast('✅ Registro salvo com sucesso!', 'success');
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
        btn.disabled = false; btn.textContent = '✅ Salvar Registro Completo';
    }
}