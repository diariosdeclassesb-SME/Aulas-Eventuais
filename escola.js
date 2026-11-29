// escola.js
let escolaAtualId = null;

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

document.addEventListener('DOMContentLoaded', async () => {
    const user = await verificarAutenticacao();
    if (!user) return;

    const perfil = await obterPerfil(user.id);
    if (perfil?.tipo !== 'escola' || !perfil.escola_id) {
        window.location.href = 'dashboard-admin.html';
        return;
    }
    escolaAtualId = perfil.escola_id;

    await carregarDadosBase();
    await carregarAlertas();
    adicionarDia();
    toggleBuscaEventual();
});

// ========== DADOS BASE ==========
async function carregarDadosBase() {
    const { data: escola } = await window.supabase.from('escolas').select('nome').eq('id', escolaAtualId).single();
    if (escola) $('escolaNome').textContent = escola.nome;

    const { data: disc } = await window.supabase.from('disciplinas').select('*').eq('ativo', true).order('nome');
    $('ausenciaDisciplina').innerHTML = '<option value="">Selecione...</option>' +
        (disc || []).map(d => `<option value="${d.id}">${esc(d.nome)}</option>`).join('');

    // Efetivos e contratados DESTA escola
    const { data: profs } = await window.supabase.from('professores').select('id, nome, tipo_vinculo')
        .in('tipo_vinculo', ['efetivo', 'contratado']).eq('escola_id', escolaAtualId).eq('ativo', true).order('nome');

    const opts = (profs || []).map(p => `<option value="${p.id}">${esc(p.nome)}</option>`).join('');
    $('profTitular').innerHTML = '<option value="">Selecione...</option>' + opts;
    $('profOutros').innerHTML = '<option value="">Selecione...</option>' +
        (profs || []).map(p => `<option value="${p.id}">${esc(p.nome)} (${p.tipo_vinculo})</option>`).join('');
}

// ========== ALERTAS ==========
async function carregarAlertas() {
    const container = $('listaAlertas');
    const { data, error } = await window.supabase.from('vw_alerta_eventuais').select('*')
        .order('dias_trabalhados', { ascending: false });

    if (error) { container.innerHTML = '<p class="alerta-vazio">Erro ao carregar alertas.</p>'; return; }
    if (!data.length) { container.innerHTML = '<p class="alerta-vazio">✅ Nenhum professor com 10+ dias no período.</p>'; return; }

    container.innerHTML = data.map(p => `
        <div class="item-alerta ${p.bloqueado ? 'alerta-15' : 'alerta-10'}">
            <div>
                <div>${esc(p.nome)}</div>
                <div style="font-size:11px;font-weight:normal;margin-top:2px;">${p.bloqueado ? '🚫 BLOQUEADO (15 dias)' : '⚠️ Em monitoramento'}</div>
            </div>
            <div style="text-align:right;"><div style="font-size:18px;">${p.dias_trabalhados}</div><div style="font-size:10px;">dias</div></div>
        </div>`).join('');
}

// ========== FORMULÁRIO ==========
window.toggleBuscaEventual = function () {
    const tipo = $('tipoSubstituto').value;
    const mostra = { eventual: 'areaEventual', efetivo_contratado: 'areaOutros', gestor: 'areaGestor' };
    ['areaEventual', 'areaOutros', 'areaGestor'].forEach(id => $(id).style.display = (id === mostra[tipo]) ? 'block' : 'none');

    $('profEventual').required = tipo === 'eventual';
    $('dataBuscaEventual').required = tipo === 'eventual';
    $('profOutros').required = tipo === 'efetivo_contratado';
    $('profOutros').disabled = tipo !== 'efetivo_contratado';
    $('gestorNome').required = tipo === 'gestor';
};

$('ausenciaTipo').addEventListener('change', (e) => {
    const semProf = e.target.value === 'sem_professor';
    $('divProfTitular').style.display = semProf ? 'none' : 'block';
    $('profTitular').required = !semProf;
    if (semProf) $('profTitular').value = '';
});

$('btnBuscarEventual').addEventListener('click', async () => {
    const dataBusca = $('dataBuscaEventual').value;
    if (!dataBusca) return mostrarToast('Informe a data da busca.', 'warning');

    const select = $('profEventual');
    select.innerHTML = '<option value="">Buscando...</option>';

    const { data, error } = await window.supabase.rpc('rpc_buscar_eventuais', {
        p_escola_id: escolaAtualId, p_categoria: $('ausenciaCategoria').value, p_data: dataBusca
    });
    if (error) { mostrarToast('Erro ao buscar: ' + error.message, 'error'); select.innerHTML = '<option value="">Erro na busca</option>'; return; }
    if (!data.length) { select.innerHTML = '<option value="">Nenhum eventual nesta categoria.</option>'; return; }

    select.innerHTML = '<option value="">Selecione o Eventual...</option>';
    data.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.eventual_id;
        let t = p.nome;
        if (p.bloqueado) { t += ` 🚫 BLOQUEADO (${p.dias_trabalhados} dias)`; opt.disabled = true; }
        else {
            t += ` — ${p.dias_trabalhados} dias no período`;
            if (p.aulas_no_dia > 0) t += ` — ${p.aulas_no_dia} aulas nesta data`;
            if (p.aulas_no_dia >= 10) opt.disabled = true;
        }
        opt.textContent = t;
        select.appendChild(opt);
    });
    mostrarToast(`${data.length} eventuais encontrados.`, 'success');
});

// ========== DIAS ==========
window.adicionarDia = function (data = '', aulas = '', periodo = '') {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    const div = document.createElement('div');
    div.className = 'dia-container';
    div.id = `dia-${id}`;
    div.innerHTML = `
        <input type="date" class="dia-data" value="${data}" required>
        <input type="number" class="dia-aulas" min="1" max="10" placeholder="Aulas" value="${aulas}" required>
        <select class="dia-periodo" required>
            <option value="">Período</option>
            ${['Manhã', 'Tarde', 'Noite'].map(p => `<option ${p === periodo ? 'selected' : ''}>${p}</option>`).join('')}
        </select>
        <button type="button" class="btn-remover-dia" onclick="document.getElementById('dia-${id}').remove()">X</button>`;
    $('listaDias').appendChild(div);
};

window.gerarDias = function () {
    const ini = $('rangeIni').value, fim = $('rangeFim').value;
    const aulas = $('rangeAulas').value, periodo = $('rangePeriodo').value;
    if (!ini || !fim || !aulas || !periodo) return mostrarToast('Preencha início, fim, aulas e período.', 'warning');
    if (fim < ini) return mostrarToast('A data final é anterior à inicial.', 'warning');

    const [a, m, d] = ini.split('-').map(Number);
    const cur = new Date(a, m - 1, d);
    const end = new Date(...fim.split('-').map((v, i) => i === 1 ? v - 1 : +v));
    const pular = $('rangeSemFds').checked;

    $('listaDias').innerHTML = '';
    let n = 0;
    while (cur <= end && n < 62) {
        const dow = cur.getDay();
        if (!(pular && (dow === 0 || dow === 6))) {
            const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
            adicionarDia(iso, aulas, periodo);
            n++;
        }
        cur.setDate(cur.getDate() + 1);
    }
    mostrarToast(`${n} dias gerados. Ajuste feriados removendo com X.`, 'success');
};

// ========== SALVAR (uma única chamada atômica) ==========
$('formRegistro').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = 'Salvando...';

    try {
        const dias = [...document.querySelectorAll('.dia-container')]
            .filter(div => div.querySelector('.dia-data'))
            .map(div => ({
                data: div.querySelector('.dia-data').value,
                qtd_aulas: parseInt(div.querySelector('.dia-aulas').value),
                periodo: div.querySelector('.dia-periodo').value
            }));
        if (!dias.length) throw new Error('Adicione ao menos um dia.');
        if (dias.some(d => !d.data || !d.qtd_aulas || !d.periodo)) throw new Error('Preencha todos os campos dos dias.');
        if (new Set(dias.map(d => d.data + d.periodo)).size !== dias.length) throw new Error('Há dias repetidos no mesmo período.');

        const datas = dias.map(d => d.data).sort();
        const semProf = $('ausenciaTipo').value === 'sem_professor';
        const tipo = $('tipoSubstituto').value;

        let subId = null, gNome = null, gCargo = null;
        if (tipo === 'eventual') subId = $('profEventual').value;
        else if (tipo === 'efetivo_contratado') subId = $('profOutros').value;
        else { gNome = $('gestorNome').value.trim(); gCargo = $('gestorCargo').value; }

        if (tipo !== 'gestor' && !subId) throw new Error('Selecione o professor substituto.');
        if (tipo === 'gestor' && !gNome) throw new Error('Informe o nome do gestor.');

        const { error } = await window.supabase.rpc('rpc_registrar_substituicao', {
            p_escola_id: escolaAtualId,
            p_ausencia: {
                professor_titular_id: semProf ? '' : $('profTitular').value,
                sem_professor: semProf,
                categoria: $('ausenciaCategoria').value,
                disciplina_id: $('ausenciaDisciplina').value,
                data_inicio: datas[0],
                data_fim: datas[datas.length - 1],
                qtd_aulas_total: parseInt($('ausenciaQtdAulas').value),
                motivo: $('ausenciaMotivo').value
            },
            p_tipo_substituto: tipo,
            p_professor_substituto_id: subId ? parseInt(subId) : null,
            p_gestor_nome: gNome,
            p_gestor_cargo: gCargo,
            p_dias: dias
        });
        if (error) throw new Error(error.message);

        mostrarToast('✅ Registro salvo com sucesso!', 'success');
        $('formRegistro').reset();
        $('listaDias').innerHTML = '';
        $('profEventual').innerHTML = '<option value="">Busque os eventuais primeiro...</option>';
        adicionarDia();
        toggleBuscaEventual();
        carregarAlertas();
    } catch (err) {
        console.error(err);
        mostrarToast(err.message, 'error');
    } finally {
        btn.disabled = false; btn.textContent = '✅ Salvar Registro Completo';
    }
});