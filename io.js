function loadData(data) {

    setProjectName(data.name);

   const list = document.getElementById('territory-list');

    data.groups.forEach(group => {
        group.territories.forEach(territory => {
            const newTerritory = loadTerritory(territory);
            list.appendChild(newTerritory.listElement);
            territories.push(newTerritory);
        });
    });

}

function loadTerritory(territoryJsonData) {

    const id = crypto.randomUUID();


    let newTerritory = {
        id: id,
        number: territoryJsonData.name,
        name: territoryJsonData.desc,
        coords: territoryJsonData.coords,
        markers: (territoryJsonData.markers || []).map(marker => ({
            ...marker,
            coords: Array.from(marker.coords)
        })),
        hiddenLayers: Array.isArray(territoryJsonData.hiddenLayers)
            ? [...territoryJsonData.hiddenLayers]
            : [],
        geojson: {
            "type": "Feature",
            "geometry": {

            },
            "properties": {
                "id": id
            }
        },
        fill: territoryJsonData.fill,
        stroke: territoryJsonData.stroke,
        thickness: territoryJsonData.thickness,
        opacity: territoryJsonData.opacity,
        listElement: null,
        view: territoryJsonData.view,
        visible: territoryJsonData.visible !== false
    };

    createTerritoryVisuals(newTerritory);

    updateTerrritory(newTerritory);

    return newTerritory;
}

const DRAFT_DATABASE_NAME = 'mapmaker';
const DRAFT_DATABASE_VERSION = 1;
const DRAFT_STORE_NAME = 'app-data';
const DRAFTS_STORAGE_KEY = 'drafts';
const SYNC_FILE_HANDLE_KEY = 'sync-file-handle';
const FILE_SYNC_DELAY = 5000;
let draftDatabasePromise;
let draftStorageReady = Promise.resolve();
let latestDraftWrite = Promise.resolve();
let draftStorageErrorReported = false;
let syncFileHandle = null;
let syncFileNeedsReconnect = false;
let syncFileGeneration = 0;
let syncFileWriteQueue = Promise.resolve();
let syncFileErrorReported = false;
let fileSyncTimer = null;
let pendingFileSync = null;
let fileSyncRevision = 0;
let fileSyncDirty = false;
let startupProjectData = null;

window.addEventListener('beforeunload', (event) => {
    if (!fileSyncDirty) return;
    event.preventDefault();
    event.returnValue = 'Niezapisane zmiany';
});

function hasUnsavedChanges() {
    return fileSyncDirty || undoStack.length > savedOn;
}

function openDraftDatabase() {
    if (!draftDatabasePromise) {
        draftDatabasePromise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DRAFT_DATABASE_NAME, DRAFT_DATABASE_VERSION);
            request.onupgradeneeded = () => {
                request.result.createObjectStore(DRAFT_STORE_NAME, { keyPath: 'key' });
            };
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    }
    return draftDatabasePromise;
}

async function readStoredDrafts(database) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(DRAFT_STORE_NAME, 'readonly');
        const request = transaction.objectStore(DRAFT_STORE_NAME).get(DRAFTS_STORAGE_KEY);
        request.onsuccess = () => resolve(request.result?.value);
        request.onerror = () => reject(request.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function readSyncFileHandle(database) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(DRAFT_STORE_NAME, 'readonly');
        const request = transaction.objectStore(DRAFT_STORE_NAME).get(SYNC_FILE_HANDLE_KEY);
        request.onsuccess = () => resolve(request.result?.value);
        request.onerror = () => reject(request.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function writeDraftsToDatabase(draftList) {
    const database = await openDraftDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(DRAFT_STORE_NAME, 'readwrite');
        transaction.objectStore(DRAFT_STORE_NAME).put({
            key: DRAFTS_STORAGE_KEY,
            value: draftList
        });
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function storeSyncFileHandle(handle) {
    await draftStorageReady;
    const database = await openDraftDatabase();
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(DRAFT_STORE_NAME, 'readwrite');
        transaction.objectStore(DRAFT_STORE_NAME).put({
            key: SYNC_FILE_HANDLE_KEY,
            value: handle
        });
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

function deleteSyncFileHandleFromDatabase(database) {
    return new Promise((resolve, reject) => {
        const transaction = database.transaction(DRAFT_STORE_NAME, 'readwrite');
        transaction.objectStore(DRAFT_STORE_NAME).delete(SYNC_FILE_HANDLE_KEY);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function removeStoredSyncFileHandle() {
    await draftStorageReady;
    const database = await openDraftDatabase();
    return deleteSyncFileHandleFromDatabase(database);
}

async function writeStoredDrafts(draftList) {
    await draftStorageReady;
    return writeDraftsToDatabase(draftList);
}

async function requestPersistentStorage() {
    const storage = navigator.storage;
    if (!storage?.persist || !storage.persisted) {
        return false;
    }

    try {
        if (await storage.persisted()) {
            return true;
        }
        return await storage.persist();
    } catch (error) {
        console.warn('Could not request persistent browser storage.', error);
        return false;
    }
}

async function restoreProjectFromFileHandle(database, handle) {
    if (!handle) return null;

    try {
        const permission = await handle.queryPermission({ mode: 'readwrite' });
        if (permission !== 'granted') {
            throw new Error('Write permission for the saved project file is not granted.');
        }

        const file = await handle.getFile();
        const project = JSON.parse(await file.text());
        if (!project || !Array.isArray(project.groups)
            || project.groups.some(group => !Array.isArray(group.territories))) {
            throw new Error('The saved project file does not contain a valid project.');
        }

        const writable = await handle.createWritable();
        await writable.abort();
        setSyncFileHandle(handle);
        return project;
    } catch (error) {
        console.warn('Could not restore the saved project file; continuing without file sync.', error);
        syncFileHandle = null;
        syncFileNeedsReconnect = false;
        updateProjectModeIndicator();
        try {
            await deleteSyncFileHandleFromDatabase(database);
        } catch (deleteError) {
            console.error('Could not clear the unavailable project file handle.', deleteError);
        }
        return null;
    }
}

async function loadStoredDrafts() {
    await requestPersistentStorage();
    const database = await openDraftDatabase();
    startupProjectData = await restoreProjectFromFileHandle(
        database,
        await readSyncFileHandle(database)
    );
    const storedDrafts = await readStoredDrafts(database);
    return storedDrafts === undefined ? [] : storedDrafts;
}

function updateProjectModeIndicator() {
    const indicator = document.getElementById('project-file-indicator');
    if (indicator) {
        indicator.textContent = syncFileHandle ? syncFileHandle.name : '';
    }
}

function updateSaveIndicator(state) {
    const indicator = document.getElementById('save-indicator');
    if (!indicator) return;

    indicator.classList.remove('saved', 'unsaved', 'saving', 'error');
    if (state && (syncFileHandle || state === 'error')) {
        indicator.classList.add(state);
    }
}

function updateProjectFileButtons() {
    const newProjectButton = document.getElementById('new-project-file-button');
    const openProjectButton = document.getElementById('open-project-button');

    if (newProjectButton) {
        newProjectButton.disabled = typeof window.showSaveFilePicker !== 'function';
    }
    if (openProjectButton) {
        openProjectButton.disabled = typeof window.showOpenFilePicker !== 'function';
    }
}

function setSyncFileHandle(handle) {
    if (fileSyncTimer !== null) {
        window.clearTimeout(fileSyncTimer);
        fileSyncTimer = null;
    }
    pendingFileSync = null;
    fileSyncDirty = false;
    fileSyncRevision++;
    syncFileHandle = handle;
    syncFileNeedsReconnect = false;
    syncFileGeneration++;
    syncFileErrorReported = false;
    updateProjectModeIndicator();
    updateSaveIndicator(handle ? 'saved' : null);
}

function reportDraftStorageError(error) {
    console.error('Could not save browser drafts.', error);
    if (!draftStorageErrorReported) {
        draftStorageErrorReported = true;
        window.alert('Nie udało się zapisać wersji roboczej w przeglądarce. Zapisz projekt do pliku, aby go nie stracić.');
    }
}

function reportFileSyncError(error) {
    console.error('Could not sync changes to the selected file.', error);
    if (syncFileHandle || syncFileNeedsReconnect) {
        syncFileHandle = null;
        syncFileNeedsReconnect = false;
        syncFileGeneration++;
        fileSyncRevision++;
        fileSyncDirty = false;
        pendingFileSync = null;
        if (fileSyncTimer !== null) {
            window.clearTimeout(fileSyncTimer);
            fileSyncTimer = null;
        }
        updateProjectModeIndicator();
        updateSaveIndicator('error');
        currentDraft.fileName = null;
        latestDraftWrite = writeStoredDrafts(drafts)
            .then(() => { draftStorageErrorReported = false; })
            .catch(reportDraftStorageError);
        removeStoredSyncFileHandle().catch(deleteError => {
            console.error('Could not clear the unavailable project file handle.', deleteError);
        });
    }
    if (!syncFileErrorReported) {
        syncFileErrorReported = true;
        window.alert('Nie udało się zsynchronizować zmian z plikiem. Zmiany pozostają zapisane w przeglądarce. Otwórz projekt ponownie, aby wznowić synchronizację, albo użyj „Zapisz w pliku”.');
    }
}

async function disconnectSyncFile() {
    if (!syncFileHandle && !syncFileNeedsReconnect) return;
    if (!await flushPendingFileSync()) {
        throw new Error('Pending changes could not be written to the project file.');
    }
    await removeStoredSyncFileHandle();
    syncFileHandle = null;
    syncFileNeedsReconnect = false;
    syncFileGeneration++;
    fileSyncDirty = false;
    updateProjectModeIndicator();
    updateSaveIndicator(null);
}

async function writeProjectFile(handle, contents) {
    const permission = await handle.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
        throw new Error('Write permission for the selected file is no longer granted.');
    }

    const writable = await handle.createWritable();
    try {
        await writable.write(contents);
        await writable.close();
    } catch (error) {
        try {
            await writable.abort();
        } catch (abortError) {
            console.error('Could not abort the failed file write.', abortError);
        }
        throw error;
    }
}

function enqueueFileSync(pending) {
    const writePromise = syncFileWriteQueue.then(async () => {
        if (pending.generation !== syncFileGeneration) return false;
        await pending.draftWritePromise;
        if (pending.generation !== syncFileGeneration) return false;
        updateSaveIndicator('saving');
        await writeProjectFile(pending.handle, pending.contents);
        return true;
    }).then(async written => {
        if (!written || pending.generation !== syncFileGeneration) return written;

        savedOn = pending.savedUndoPosition;
        syncFileErrorReported = false;
        if (pendingFileSync && pendingFileSync.revision <= pending.revision) {
            pendingFileSync = null;
        }
        if (pending.revision === fileSyncRevision) {
            fileSyncDirty = false;
            pending.draft.persistedToDisk = true;
            updateSaveIndicator('saved');
            latestDraftWrite = writeStoredDrafts(drafts)
                .then(() => { draftStorageErrorReported = false; })
                .catch(reportDraftStorageError);
            await latestDraftWrite;
        } else {
            updateSaveIndicator('unsaved');
        }
        return true;
    }).catch(error => {
        reportFileSyncError(error);
        if (pending.generation === syncFileGeneration
            && (!pendingFileSync || pendingFileSync.revision < pending.revision)) {
            pendingFileSync = pending;
        }
        return false;
    });
    syncFileWriteQueue = writePromise;
    return writePromise;
}

async function flushPendingFileSync() {
    if (fileSyncTimer !== null) {
        window.clearTimeout(fileSyncTimer);
        fileSyncTimer = null;
    }

    const pending = pendingFileSync;
    if (pending) {
        pendingFileSync = null;
        await enqueueFileSync(pending);
    } else {
        await syncFileWriteQueue;
    }
    return !fileSyncDirty;
}

async function saveProjectFileNow() {
    if (!syncFileHandle) return;

    try {
        await flushPendingFileSync();
    } catch (error) {
        reportFileSyncError(error);
    }
}

function syncProjectToFile(projectData, draftWritePromise = latestDraftWrite) {
    if (!syncFileHandle) {
        if (syncFileNeedsReconnect && !syncFileErrorReported) {
            reportFileSyncError(new Error('The saved file permission needs to be renewed.'));
        }
        return;
    }

    const handle = syncFileHandle;
    const generation = syncFileGeneration;
    pendingFileSync = {
        handle,
        generation,
        contents: JSON.stringify(projectData),
        draftWritePromise,
        draft: currentDraft,
        savedUndoPosition: undoStack.length,
        revision: ++fileSyncRevision
    };
    fileSyncDirty = true;
    updateSaveIndicator('unsaved');

    if (fileSyncTimer !== null) {
        window.clearTimeout(fileSyncTimer);
    }
    fileSyncTimer = window.setTimeout(() => {
        fileSyncTimer = null;
        const pending = pendingFileSync;
        pendingFileSync = null;
        if (pending) {
            enqueueFileSync(pending);
        }
    }, FILE_SYNC_DELAY);
}

async function findDrafts() {
    
    draftStorageReady = loadStoredDrafts();
    try {
        drafts = (await draftStorageReady)
            .filter(draft => draft.data && draft.persistedToDisk !== true)
            .map(draft => {
                draft.persistedToDisk = false;
                draft.fileName = typeof draft.fileName === 'string' ? draft.fileName : null;
                return draft;
            })
            .sort((a, b) => b.timestamp - a.timestamp);

        if (startupProjectData) {
            await changeProject(startupProjectData);
            currentDraft = {
                timestamp: Date.now(),
                data: getJSONtoSave(),
                persistedToDisk: true,
                fileName: syncFileHandle ? syncFileHandle.name : null
            };
            drafts.push(currentDraft);
        }

        const draftList = document.getElementById('draft-list');
        for (let draft of drafts.filter(draft => draft.persistedToDisk !== true)) {
            let draftButton = document.createElement('button');
            draftButton.textContent = `${draft.data.name}\u2003${new Date(draft.timestamp).toLocaleString()}`;
            if (draft.fileName) {
                draftButton.appendChild(document.createElement('br'));
                const fileName = document.createElement('small');
                fileName.textContent = draft.fileName;
                draftButton.appendChild(fileName);
            }
            draftButton.onclick = async () => {
                try {
                    await disconnectSyncFile();
                } catch (error) {
                    reportFileSyncError(error);
                    return;
                }
                currentDraft = draft;
                await changeProject(draft.data);
                closePopover(draftButton);
            };

            let div = document.createElement('div');
            div.appendChild(draftButton);

            let deleteButton = document.createElement('button');
            deleteButton.innerText = "Usuń";
            deleteButton.onclick = async () => {
                if (!window.confirm("Czy na pewno chcesz usunąć ten szkic?")) {
                    return;
                }
                drafts.splice(drafts.indexOf(draft), 1);
                div.remove();
                if (draftList.firstChild === null) {
                    closePopover(draftButton);
                }
                try {
                    await writeStoredDrafts(drafts);
                    draftStorageErrorReported = false;
                } catch (error) {
                    reportDraftStorageError(error);
                }
            };
            div.appendChild(deleteButton);
            draftList.appendChild(div);
        }
        if (drafts.length > 0) {
            document.getElementById('draft-recovery').style.display = 'block';
        }

        if (!drafts.includes(currentDraft)) {
            drafts.push(currentDraft);
        }
        if (typeof currentDraft.persistedToDisk !== 'boolean') {
            currentDraft.persistedToDisk = false;
        }
        latestDraftWrite = writeStoredDrafts(drafts)
            .then(() => { draftStorageErrorReported = false; })
            .catch(reportDraftStorageError);
        await latestDraftWrite;
    } catch (error) {
        reportDraftStorageError(error);
    }
}

function getJSONtoSave() {
    return {
        v: 1,
        name: currentProjectName,
        groups: [{
            territories: territories.map(t => ({
                name: t.number,
                desc: t.name,
                coords: t.coords,
                markers: t.markers,
                hiddenLayers: t.hiddenLayers,
                fill: t.fill,
                stroke: t.stroke,
                thickness: t.thickness,
                opacity: t.opacity,
                view: t.view
            }))
        }],
    }
}

/**
 * To call after every change in the document - updates the current draft
 */
function documentChanged() {
    updateCurrentDraft();
}

function updateCurrentDraft() {
    currentDraft.timestamp = Date.now();
    currentDraft.data = getJSONtoSave();
    currentDraft.persistedToDisk = false;
    currentDraft.fileName = syncFileHandle ? syncFileHandle.name : null;
    const writePromise = writeStoredDrafts(drafts)
        .then(() => { draftStorageErrorReported = false; })
        .catch(reportDraftStorageError);
    latestDraftWrite = writePromise;
    syncProjectToFile(currentDraft.data, writePromise);
    return latestDraftWrite;
}

function setCurrentDraftPersistedToDisk(persistedToDisk) {
    currentDraft.persistedToDisk = Boolean(persistedToDisk && syncFileHandle);
    currentDraft.fileName = syncFileHandle ? syncFileHandle.name : null;
    latestDraftWrite = writeStoredDrafts(drafts)
        .then(() => { draftStorageErrorReported = false; })
        .catch(reportDraftStorageError);
    return latestDraftWrite;
}

async function beginProjectDraft(projectData, persistedToDisk = false, fileName = null) {
    currentDraft = {
        timestamp: Date.now(),
        data: projectData,
        persistedToDisk: Boolean(persistedToDisk),
        fileName: persistedToDisk ? fileName : null
    };
    drafts.push(currentDraft);
    latestDraftWrite = writeStoredDrafts(drafts)
        .then(() => { draftStorageErrorReported = false; })
        .catch(reportDraftStorageError);
    await latestDraftWrite;
}

function createEmptyProjectData() {
    return {
        v: 1,
        name: 'Nienazwany projekt',
        groups: [{ territories: [] }]
    };
}

async function closeProject(button) {
    if (hasUnsavedChanges() && !window.confirm("Zamknięcie projektu spowoduje utratę niezapisanych zmian. Kontynuować?")) {
        return;
    }

    try {
        await disconnectSyncFile();
        await changeProject(createEmptyProjectData());
        await beginProjectDraft(getJSONtoSave());
        closePopover(button);
    } catch (error) {
        console.error('Could not close the current project.', error);
        window.alert('Nie udało się zamknąć projektu. Spróbuj ponownie.');
    }
}


function save() {
    const data = new Blob([JSON.stringify(getJSONtoSave())], { type: 'application/json' });
    const downloadUrl = URL.createObjectURL(data);
    const downloadAnchorNode = document.createElement('a');
    downloadAnchorNode.setAttribute("href", downloadUrl);
    downloadAnchorNode.setAttribute("download", currentProjectName ? currentProjectName + ".territory.json" : "territory.json");
    document.body.appendChild(downloadAnchorNode); // required for firefox
    downloadAnchorNode.click();
    downloadAnchorNode.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    savedOn = undoStack.length;
}

function load() {
    if (hasUnsavedChanges() && !window.confirm("Wczytanie pliku spowoduje utratę niezapisanych zmian. Kontynuować?")) {
        return;
    }

    loadWithFileInput();
}

async function openProject(button) {
    if (hasUnsavedChanges() && !window.confirm("Wczytanie pliku spowoduje utratę niezapisanych zmian. Kontynuować?")) {
        return;
    }

    if (typeof window.showOpenFilePicker !== 'function') {
        window.alert('Ta przeglądarka nie obsługuje otwierania projektu z automatyczną synchronizacją. Użyj „Otwórz z pliku”, aby zaimportować projekt.');
        return;
    }

    if (await openProjectWithFileSystemAccess()) {
        closePopover(button);
    }
}

async function newProjectFile(button) {
    if (hasUnsavedChanges() && !window.confirm("Utworzenie nowego projektu spowoduje utratę niezapisanych zmian. Kontynuować?")) {
        return;
    }

    if (typeof window.showSaveFilePicker !== 'function') {
        window.alert('Ta przeglądarka nie obsługuje tworzenia projektu z automatyczną synchronizacją.');
        return;
    }

    try {
        const handle = await window.showSaveFilePicker({
            suggestedName: 'Nienazwany projekt.territory.json',
            types: [{
                description: 'Project JSON',
                accept: { 'application/json': ['.json'] }
            }]
        });
        const project = createEmptyProjectData();
        const permission = await handle.requestPermission({ mode: 'readwrite' });
        if (permission !== 'granted') {
            window.alert('Nie przyznano dostępu do zapisu. Projekt nie został utworzony.');
            return;
        }

        await writeProjectFile(handle, JSON.stringify(project));
        await disconnectSyncFile();
        await changeProject(project);
        const undoPositionAfterLoad = undoStack.length;
        await beginProjectDraft(getJSONtoSave(), true, handle.name);
        setSyncFileHandle(handle);
        if (undoStack.length > undoPositionAfterLoad) {
            updateCurrentDraft();
        }
        savedOn = undoStack.length;

        try {
            await storeSyncFileHandle(handle);
        } catch (error) {
            console.error('Could not remember the selected file for future sessions.', error);
            window.alert('Projekt będzie synchronizowany do czasu zamknięcia strony, ale nie udało się zapamiętać go na przyszłość.');
        }
        closePopover(button);
    } catch (error) {
        if (error.name === 'AbortError') return;
        console.error('Could not create the project file.', error);
        window.alert('Nie udało się utworzyć pliku projektu.');
    }
}

async function openProjectWithFileSystemAccess() {
    let fileSelected = false;
    try {
        const [handle] = await window.showOpenFilePicker({
            types: [{
                description: 'Project JSON',
                accept: { 'application/json': ['.json'] }
            }]
        });
        if (!handle) return false;
        fileSelected = true;

        const canWrite = typeof handle.requestPermission === 'function'
            && typeof handle.createWritable === 'function';
        const permissionResult = canWrite
            ? handle.requestPermission({ mode: 'readwrite' })
                .then(permission => ({ permission }))
                .catch(error => ({ error }))
            : Promise.resolve({ permission: 'denied' });

        const file = await handle.getFile();
        const project = JSON.parse(await file.text());
        await disconnectSyncFile();
        await changeProject(project);
        const undoPositionAfterLoad = undoStack.length;
        await beginProjectDraft(getJSONtoSave());

        const result = await permissionResult;
        if (result.permission !== 'granted') {
            if (result.error) {
                console.warn('Could not get write permission for the selected file.', result.error);
            }
            window.alert('Plik został otwarty, ale automatyczny zapis nie jest dostępny bez zgody na zapis. Możesz użyć „Zapisz w pliku”.');
            return true;
        }

        setSyncFileHandle(handle);
        await setCurrentDraftPersistedToDisk(true);
        if (undoStack.length > undoPositionAfterLoad) {
            updateCurrentDraft();
        }
        try {
            await storeSyncFileHandle(handle);
            window.alert('Automatyczna synchronizacja z wybranym plikiem jest włączona.');
        } catch (error) {
            console.error('Could not remember the selected file for future sessions.', error);
            window.alert('Plik będzie synchronizowany do czasu zamknięcia strony, ale nie udało się zapamiętać go na przyszłość.');
        }
        return true;
    } catch (error) {
        if (error.name === 'AbortError') return false;
        console.error('Could not open the selected project file.', error);
        window.alert('Nie udało się otworzyć pliku. Sprawdź, czy zawiera poprawny projekt JSON.');
        return fileSelected;
    }
}

function loadWithFileInput() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (event) => {
        const file = event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const project = JSON.parse(e.target.result);
                await disconnectSyncFile();
                await changeProject(project);
                await beginProjectDraft(getJSONtoSave());
            } catch (error) {
                console.error('Could not load the selected project file.', error);
                window.alert('Nie udało się otworzyć pliku. Sprawdź, czy zawiera poprawny projekt JSON.');
            }
        };
        reader.onerror = () => {
            console.error('Could not read the selected project file.', reader.error);
            window.alert('Nie udało się odczytać wybranego pliku.');
        };
        reader.readAsText(file);
    };
    input.click();
}

async function changeProject(data) {
    if (!map.loaded()) {
        await new Promise(resolve => {
            map.on('load', () => resolve());
        });
    }

    if (!syncFileHandle) {
        updateSaveIndicator(null);
    }

    selectTerritoryForEditing(null);
    for (let territory of territories) {
        deleteTerritoryVisuals(territory);
    }
    territories = [];
    loadData(data);
    if (territories.length > 0) {
        selectTerritoryForEditing(territories[0]);

        map.fitBounds(territories.reduce((bounds, territory) => {
            return bounds.extend(territory.coords[0].reduce((bounds, coord) => {
                return bounds.extend(coord);
            }, new maplibregl.LngLatBounds(territory.coords[0][0], territory.coords[0][0])));
        }, new maplibregl.LngLatBounds(territories[0].coords[0][0], territories[0].coords[0][0])),
            {
                padding: 100
            });

    }
    undoStack = [];
    redoStack = [];
    savedOn = 0;
}
