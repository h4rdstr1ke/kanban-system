const socket = io();
let currentTasks = {};
let columns = [];
let currentEditTaskId = null;
let currentEditColumn = null;

// DOM элементы
const board = document.getElementById('board');
const notificationsDiv = document.getElementById('notifications');

// --- Обработка real-time событий ---
socket.on('tasks_update', (data) => {
    currentTasks = data.tasks;
    columns = data.customColumns;
    renderBoard();
});

socket.on('notification', (notif) => {
    const el = document.createElement('div');
    el.className = `notification ${notif.type}`;
    el.innerHTML = `📢 ${notif.message}`;
    if (notificationsDiv) {
        notificationsDiv.prepend(el);
    }
    setTimeout(() => el.remove(), 4000);
});

// --- Рендер канбан-доски ---
// --- Рендер канбан-доски ---
// --- Рендер канбан-доски ---
function renderBoard() {
    if (!board) return;
    board.innerHTML = '';
    columns.forEach(col => {
        const columnDiv = document.createElement('div');
        columnDiv.className = 'column';
        columnDiv.dataset.column = col;
        
        const taskCount = currentTasks[col]?.length || 0;
        const isSystemColumn = ['todo', 'inprogress', 'done'].includes(col);
        
        // Заголовок колонки с кнопкой удаления (если не системная)
        columnDiv.innerHTML = `
            <h3>
                <div class="column-header">
                    <span>${getColumnTitle(col)}</span>
                    <span class="task-count">${taskCount}</span>
                </div>
                ${!isSystemColumn ? `<button class="delete-column-btn" data-column="${col}" title="Удалить колонку">🗑️</button>` : ''}
            </h3>
            <div class="task-list" data-column="${col}"></div>
        `;
        
        const taskList = columnDiv.querySelector('.task-list');
        
        (currentTasks[col] || []).forEach((task, idx) => {
            const card = createTaskCard(task, col);
            card.draggable = true;
            card.ondragstart = (e) => {
                e.dataTransfer.setData('text/plain', JSON.stringify({ 
                    taskId: task.id, 
                    sourceCol: col, 
                    index: idx 
                }));
                card.classList.add('dragging');
            };
            card.ondragend = (e) => card.classList.remove('dragging');
            taskList.appendChild(card);
        });
        
        // Обработчик удаления колонки
        const deleteBtn = columnDiv.querySelector('.delete-column-btn');
        if (deleteBtn) {
            deleteBtn.onclick = () => {
                const colName = deleteBtn.dataset.column;
                const taskCount = currentTasks[colName]?.length || 0;
                const message = taskCount > 0 
                    ? `В колонке "${getColumnTitle(colName)}" есть ${taskCount} задач(а). Они будут перемещены в "Сделать". Удалить?`
                    : `Удалить колонку "${getColumnTitle(colName)}"?`;
                
                if (confirm(message)) {
                    socket.emit('delete_column', colName);
                }
            };
        }
        
        taskList.ondragover = (e) => e.preventDefault();
        taskList.ondrop = (e) => {
            e.preventDefault();
            const data = JSON.parse(e.dataTransfer.getData('text/plain'));
            const targetCol = taskList.dataset.column;
            if (data.sourceCol !== targetCol) {
                const newIndex = Array.from(taskList.children).findIndex(el => el === e.target.closest('.task-card'));
                socket.emit('move_task', {
                    taskId: data.taskId,
                    sourceCol: data.sourceCol,
                    targetCol: targetCol,
                    newIndex: newIndex === -1 ? taskList.children.length : newIndex
                });
            }
        };
        board.appendChild(columnDiv);
    });
}

// --- Вспомогательные функции ---
function getColumnTitle(col) {
    const titles = { 
        'todo': '📌 Сделать', 
        'inprogress': '⚙️ В прогрессе', 
        'done': '✅ Готово' 
    };
    return titles[col] || `📋 ${col}`;
}

function escapeHtml(str) {
    if (!str) return '';
    return str.replace(/[&<>]/g, function(m) {
        if (m === '&') return '&amp;';
        if (m === '<') return '&lt;';
        if (m === '>') return '&gt;';
        return m;
    });
}

function formatDate(timestamp) {
    if (!timestamp) return '—';
    const date = new Date(timestamp);
    return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function getPriorityIcon(priority) {
    switch(priority) {
        case 'high': return '🔴';
        case 'medium': return '🟡';
        case 'low': return '🟢';
        default: return '⚪';
    }
}

function getPriorityText(priority) {
    switch(priority) {
        case 'high': return 'Высокий';
        case 'medium': return 'Средний';
        case 'low': return 'Низкий';
        default: return priority;
    }
}

// --- Создание карточки задачи ---
function createTaskCard(task, column) {
    const div = document.createElement('div');
    div.className = `task-card priority-${task.priority}`;
    
    const tagsHtml = (task.tags || []).map(t => `<span class="tag">#${escapeHtml(t)}</span>`).join('');
    
    let deadlineHtml = '';
    if (task.deadline) {
        const isOverdue = task.deadline < Date.now() && task.status !== 'done';
        deadlineHtml = `<div class="task-deadline ${isOverdue ? 'overdue' : ''}">
            ⏰ Дедлайн: ${formatDate(task.deadline)}
        </div>`;
    }
    
    const description = task.description && task.description.length > 100 
        ? task.description.substring(0, 100) + '...' 
        : task.description || '';
    
    div.innerHTML = `
        <div class="task-title">${escapeHtml(task.title)}</div>
        ${description ? `<div class="task-description">${escapeHtml(description)}</div>` : ''}
        <div class="task-meta">
            <span class="task-priority ${task.priority}">
                ${getPriorityIcon(task.priority)} ${getPriorityText(task.priority)}
            </span>
            <span class="task-date">📅 ${formatDate(task.createdAt)}</span>
        </div>
        ${deadlineHtml}
        ${tagsHtml ? `<div class="task-tags">${tagsHtml}</div>` : ''}
        <div class="task-actions">
            <button class="edit-task" data-id="${task.id}" data-col="${column}">✏️ Редактировать</button>
            <button class="delete-task" data-id="${task.id}" data-col="${column}">🗑️ Удалить</button>
        </div>
    `;
    
    div.querySelector('.edit-task').onclick = () => openEditModal(task, column);
    div.querySelector('.delete-task').onclick = () => {
        if (confirm(`Удалить задачу "${task.title}"?`)) {
            socket.emit('delete_task', { taskId: task.id, column });
        }
    };
    
    return div;
}

// --- Открытие модального окна редактирования ---
function openEditModal(task, column) {
    console.log('Открываем редактирование:', task);
    currentEditTaskId = task.id;
    currentEditColumn = column;
    
    const editModal = document.getElementById('editModal');
    const editTitle = document.getElementById('editTitle');
    const editDesc = document.getElementById('editDesc');
    const editPriority = document.getElementById('editPriority');
    const editTags = document.getElementById('editTags');
    const editDeadline = document.getElementById('editDeadline');
    
    if (!editModal) {
        console.error('Модальное окно редактирования не найдено');
        alert('Ошибка: форма редактирования не загружена');
        return;
    }
    
    if (editTitle) editTitle.value = task.title || '';
    if (editDesc) editDesc.value = task.description || '';
    if (editPriority) editPriority.value = task.priority || 'medium';
    if (editTags) editTags.value = (task.tags || []).join(', ');
    
    if (editDeadline && task.deadline) {
        const date = new Date(task.deadline);
        const formatted = date.toISOString().slice(0, 16);
        editDeadline.value = formatted;
    } else if (editDeadline) {
        editDeadline.value = '';
    }
    
    editModal.style.display = 'flex';
}

// --- Сохранение редактирования ---
function saveEdit() {
    const editTitle = document.getElementById('editTitle');
    const editDesc = document.getElementById('editDesc');
    const editPriority = document.getElementById('editPriority');
    const editTags = document.getElementById('editTags');
    const editDeadline = document.getElementById('editDeadline');
    
    const updates = {
        title: editTitle ? editTitle.value.trim() : '',
        description: editDesc ? editDesc.value : '',
        priority: editPriority ? editPriority.value : 'medium',
        tags: editTags ? editTags.value.split(',').map(t => t.trim()).filter(t => t) : []
    };
    
    if (editDeadline && editDeadline.value) {
        updates.deadline = new Date(editDeadline.value).getTime();
    } else {
        updates.deadline = null;
    }
    
    if (!updates.title) {
        alert('Название задачи не может быть пустым');
        return;
    }
    
    socket.emit('update_task', {
        taskId: currentEditTaskId,
        updates: updates,
        oldStatus: currentEditColumn,
        newStatus: currentEditColumn
    });
    
    const editModal = document.getElementById('editModal');
    if (editModal) editModal.style.display = 'none';
    currentEditTaskId = null;
    currentEditColumn = null;
}

// --- Инициализация модальных окон ---
function initModals() {
    const taskModal = document.getElementById('taskModal');
    const createTaskBtn = document.getElementById('createTaskBtn');
    const cancelTaskBtn = document.getElementById('cancelTaskBtn');
    const saveTaskBtn = document.getElementById('saveTaskBtn');
    const closeBtn = document.querySelector('.close');
    
    const editModal = document.getElementById('editModal');
    const cancelEditBtn = document.getElementById('cancelEditBtn');
    const saveEditBtn = document.getElementById('saveEditBtn');
    const closeEditBtn = document.querySelector('.close-edit');
    
    // Создание задачи
    if (createTaskBtn) {
        createTaskBtn.onclick = () => {
            const now = new Date();
            const formattedDate = now.toLocaleString('ru-RU', {
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit'
            });
            const createdDate = document.getElementById('createdDate');
            if (createdDate) createdDate.value = formattedDate;
            if (taskModal) taskModal.style.display = 'flex';
        };
    } else {
        console.error('Кнопка createTaskBtn не найдена');
    }
    
    if (cancelTaskBtn) {
        cancelTaskBtn.onclick = () => {
            if (taskModal) taskModal.style.display = 'none';
            clearTaskForm();
        };
    }
    
    if (saveTaskBtn) {
        saveTaskBtn.onclick = () => {
            const titleInput = document.getElementById('taskTitle');
            const title = titleInput ? titleInput.value.trim() : '';
            if (!title) {
                alert('❌ Пожалуйста, укажите название задачи');
                return;
            }
            
            const tagsInput = document.getElementById('taskTags');
            const tags = tagsInput ? tagsInput.value.split(',').map(t => t.trim()).filter(t => t) : [];
            
            let deadline = null;
            const deadlineInput = document.getElementById('taskDeadline');
            if (deadlineInput && deadlineInput.value) {
                deadline = new Date(deadlineInput.value).getTime();
            }
            
            const taskData = {
                title: title,
                description: document.getElementById('taskDesc')?.value || '',
                priority: document.getElementById('taskPriority')?.value || 'medium',
                tags: tags,
                deadline: deadline,
                status: document.getElementById('taskStatus')?.value || 'todo'
            };
            
            socket.emit('create_task', taskData);
            
            if (taskModal) taskModal.style.display = 'none';
            clearTaskForm();
        };
    }
    
    if (closeBtn) {
        closeBtn.onclick = () => {
            if (taskModal) taskModal.style.display = 'none';
            clearTaskForm();
        };
    }
    
    // Редактирование задачи
    if (cancelEditBtn) {
        cancelEditBtn.onclick = () => {
            if (editModal) editModal.style.display = 'none';
        };
    }
    
    if (saveEditBtn) {
        saveEditBtn.onclick = saveEdit;
    }
    
    if (closeEditBtn) {
        closeEditBtn.onclick = () => {
            if (editModal) editModal.style.display = 'none';
        };
    }
    
    // Закрытие по клику вне окна
    window.onclick = (event) => {
        if (event.target === taskModal) {
            taskModal.style.display = 'none';
            clearTaskForm();
        }
        if (event.target === editModal) {
            editModal.style.display = 'none';
        }
    };
}

// Очистка формы создания
function clearTaskForm() {
    const taskTitle = document.getElementById('taskTitle');
    const taskDesc = document.getElementById('taskDesc');
    const taskPriority = document.getElementById('taskPriority');
    const taskTags = document.getElementById('taskTags');
    const taskDeadline = document.getElementById('taskDeadline');
    const taskStatus = document.getElementById('taskStatus');
    const createdDate = document.getElementById('createdDate');
    
    if (taskTitle) taskTitle.value = '';
    if (taskDesc) taskDesc.value = '';
    if (taskPriority) taskPriority.value = 'medium';
    if (taskTags) taskTags.value = '';
    if (taskDeadline) taskDeadline.value = '';
    if (taskStatus) taskStatus.value = 'todo';
    if (createdDate) createdDate.value = '';
}

// --- Админ: добавление колонки ---
function initAdmin() {
    const addColumnBtn = document.getElementById('addColumnBtn');
    const newColumnInput = document.getElementById('newColumnName');
    
    if (addColumnBtn) {
        addColumnBtn.onclick = () => {
            if (newColumnInput) {
                const colName = newColumnInput.value.trim();
                if (colName) {
                    socket.emit('add_column', colName);
                    newColumnInput.value = '';
                } else {
                    alert('Введите название колонки');
                }
            }
        };
    }
    
    if (newColumnInput) {
        newColumnInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && addColumnBtn) {
                addColumnBtn.click();
            }
        });
    }
}

// --- Запуск инициализации после загрузки DOM ---
document.addEventListener('DOMContentLoaded', () => {
    console.log('DOM загружен, инициализация...');
    initModals();
    initAdmin();
});

console.log('Клиентский скрипт загружен');