const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));
app.use(express.json());

// --- In-memory хранилище ---
let tasks = {
  'todo': [
    { id: '1', title: 'Изучить event-driven архитектуру', description: 'Прочитать про Kafka/RabbitMQ', priority: 'high', tags: ['arch'], createdAt: Date.now(), deadline: Date.now() + 86400000, status: 'todo' },
    { id: '2', title: 'Настроить WebSockets', description: 'Для real-time обновлений', priority: 'medium', tags: ['socket'], createdAt: Date.now(), deadline: null, status: 'todo' }
  ],
  'inprogress': [
    { id: '3', title: 'Спроектировать очередь задач', description: 'С дедубликацией', priority: 'high', tags: ['queue'], createdAt: Date.now(), deadline: Date.now() + 172800000, status: 'inprogress' }
  ],
  'done': []
};

let customColumns = ['todo', 'inprogress', 'done'];

// --- Очередь событий ---
const eventQueue = [];
const processedEvents = new Set();

function processEvent(event) {
  const eventId = `${event.taskId}_${event.type}_${event.timestamp}`;
  if (processedEvents.has(eventId)) {
    console.log('Duplicate event ignored:', eventId);
    return;
  }
  processedEvents.add(eventId);
  
  console.log('Processing event:', event);
  
  if (event.type === 'task_created' && event.taskData.priority === 'high') {
    io.emit('notification', { message: `⚠️ HIGH PRIORITY: ${event.taskData.title}`, type: 'warning' });
  }
  
  if (event.type === 'task_moved') {
    const statusNames = {
      'todo': '📌 Сделать',
      'inprogress': '⚙️ В прогрессе',
      'done': '✅ Готово'
    };
    const oldName = statusNames[event.oldStatus] || event.oldStatus;
    const newName = statusNames[event.newStatus] || event.newStatus;
    
    io.emit('notification', { 
      message: `🔄 "${event.taskData.title}" перемещена из ${oldName} в ${newName}`, 
      type: 'info' 
    });
    
    if (event.newStatus === 'inprogress') {
      io.emit('notification', { 
        message: `🚀 Задача "${event.taskData.title}" начата! Работаем!`, 
        type: 'success' 
      });
    }
    
    if (event.newStatus === 'done') {
      io.emit('notification', { 
        message: `🎉 Задача "${event.taskData.title}" выполнена!`, 
        type: 'success' 
      });
    }
  }
  
  if (event.type === 'task_updated' && event.changes?.priority === 'high') {
    io.emit('notification', { 
      message: `⚠️ Приоритет повышен до HIGH: ${event.taskData.title}`, 
      type: 'warning' 
    });
  }
  
  if (event.type === 'task_deleted') {
    io.emit('notification', { 
      message: `🗑️ Задача "${event.taskData.title}" удалена`, 
      type: 'info' 
    });
  }
}

setInterval(() => {
  if (eventQueue.length > 0) {
    const ev = eventQueue.shift();
    processEvent(ev);
  }
}, 500);

function emitToAll() {
  io.emit('tasks_update', { tasks, customColumns });
}

function getColumnTitle(col) {
  const titles = { 
    'todo': 'Сделать', 
    'inprogress': 'В прогрессе', 
    'done': 'Готово' 
  };
  return titles[col] || col;
}

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  socket.emit('tasks_update', { tasks, customColumns });
  
  // Создание задачи
  socket.on('create_task', ({ title, description, priority, tags, deadline, status }) => {
    const taskStatus = status || 'todo';
    const newTask = {
      id: uuidv4(),
      title: title,
      description: description || '',
      priority: priority || 'medium',
      tags: tags || [],
      createdAt: Date.now(),
      deadline: deadline || null,
      status: taskStatus
    };
    
    if (!tasks[taskStatus]) {
      tasks[taskStatus] = [];
    }
    tasks[taskStatus].push(newTask);
    
    eventQueue.push({
      type: 'task_created',
      taskId: newTask.id,
      taskData: newTask,
      timestamp: Date.now()
    });
    
    emitToAll();
    console.log('Task created:', newTask.title);
  });
  
  // Перемещение задачи
  socket.on('move_task', ({ taskId, sourceCol, targetCol, newIndex }) => {
    const taskIndex = tasks[sourceCol].findIndex(t => t.id === taskId);
    if (taskIndex === -1) return;
    
    const task = tasks[sourceCol][taskIndex];
    const oldStatus = task.status;
    
    tasks[sourceCol].splice(taskIndex, 1);
    task.status = targetCol;
    
    if (!tasks[targetCol]) {
      tasks[targetCol] = [];
    }
    tasks[targetCol].splice(newIndex, 0, task);
    
    eventQueue.push({
      type: 'task_moved',
      taskId: task.id,
      taskData: task,
      oldStatus: oldStatus,
      newStatus: targetCol,
      timestamp: Date.now()
    });
    
    emitToAll();
    console.log(`Task moved: ${task.title} from ${sourceCol} to ${targetCol}`);
  });
  
  // Обновление задачи
  socket.on('update_task', ({ taskId, updates, oldStatus, newStatus }) => {
    let found = false;
    for (let col of customColumns) {
      const task = tasks[col]?.find(t => t.id === taskId);
      if (task) {
        Object.assign(task, updates);
        
        eventQueue.push({
          type: 'task_updated',
          taskId: task.id,
          taskData: task,
          changes: updates,
          timestamp: Date.now()
        });
        found = true;
        break;
      }
    }
    if (found) emitToAll();
  });
  
  // Удаление задачи
  socket.on('delete_task', ({ taskId, column }) => {
    const idx = tasks[column]?.findIndex(t => t.id === taskId);
    if (idx !== -1 && idx !== undefined) {
      const deleted = tasks[column][idx];
      tasks[column].splice(idx, 1);
      eventQueue.push({
        type: 'task_deleted',
        taskId: deleted.id,
        taskData: deleted,
        timestamp: Date.now()
      });
      emitToAll();
      console.log('Task deleted:', deleted.title);
    }
  });
  
  // Добавление колонки (админ)
  socket.on('add_column', (colName) => {
    if (!customColumns.includes(colName) && colName.trim()) {
      customColumns.push(colName);
      tasks[colName] = [];
      emitToAll();
      io.emit('notification', { 
        message: `✨ Новая колонка "${colName}" добавлена`, 
        type: 'info' 
      });
    }
  });
  

  socket.on('delete_column', (colName) => {
    const systemColumns = ['todo', 'inprogress', 'done'];
    if (systemColumns.includes(colName)) {
      io.emit('notification', { 
        message: `❌ Нельзя удалить системную колонку "${getColumnTitle(colName)}"`, 
        type: 'warning' 
      });
      return;
    }
    
    if (customColumns.includes(colName)) {
      const index = customColumns.indexOf(colName);
      customColumns.splice(index, 1);
      
      if (tasks[colName] && tasks[colName].length > 0) {
        const movedTasks = [...tasks[colName]];
        movedTasks.forEach(task => {
          task.status = 'todo';
          tasks['todo'].push(task);
        });
        io.emit('notification', { 
          message: `📦 ${movedTasks.length} задач(а) перемещены в колонку "Сделать"`, 
          type: 'info' 
        });
      }
      
      delete tasks[colName];
      emitToAll();
      io.emit('notification', { 
        message: `🗑️ Колонка "${colName}" удалена`, 
        type: 'success' 
      });
    }
  });

  
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`📊 Columns: ${customColumns.join(', ')}`);
});