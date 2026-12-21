use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct TaskHandle {
    pub cancelled: Arc<AtomicBool>,
    pub child_pid: Arc<Mutex<Option<u32>>>,
}

impl TaskHandle {
    pub fn new() -> Self {
        Self {
            cancelled: Arc::new(AtomicBool::new(false)),
            child_pid: Arc::new(Mutex::new(None)),
        }
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }

    pub fn mark_cancelled(&self) {
        self.cancelled.store(true, Ordering::SeqCst);
    }

    pub fn set_child_pid(&self, pid: Option<u32>) {
        if let Ok(mut guard) = self.child_pid.lock() {
            *guard = pid;
        }
    }
}

#[derive(Default)]
pub struct AppState {
    tasks: Mutex<HashMap<String, TaskHandle>>,
}

impl AppState {
    pub fn register_task(&self, id: &str) -> TaskHandle {
        let handle = TaskHandle::new();
        if let Ok(mut map) = self.tasks.lock() {
            map.insert(id.to_string(), handle.clone());
        }
        handle
    }

    pub fn unregister_task(&self, id: &str) {
        if let Ok(mut map) = self.tasks.lock() {
            map.remove(id);
        }
    }

    pub fn cancel_task(&self, id: &str) -> bool {
        if let Ok(map) = self.tasks.lock() {
            if let Some(handle) = map.get(id) {
                handle.mark_cancelled();
                return true;
            }
        }
        false
    }
}
