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
let draftDatabasePromise;
let draftStorageReady = Promise.resolve();
let draftStorageErrorReported = false;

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

async function loadStoredDrafts() {
    await requestPersistentStorage();
    const database = await openDraftDatabase();
    const storedDrafts = await readStoredDrafts(database);
    return storedDrafts === undefined ? [] : storedDrafts;
}

function reportDraftStorageError(error) {
    console.error('Could not save browser drafts.', error);
    if (!draftStorageErrorReported) {
        draftStorageErrorReported = true;
        window.alert('Nie udało się zapisać wersji roboczej w przeglądarce. Zapisz projekt do pliku, aby go nie stracić.');
    }
}

async function findDrafts() {
    draftStorageReady = loadStoredDrafts();
    try {
        drafts = (await draftStorageReady)
            .filter(draft => draft.data)
            .sort((a, b) => b.timestamp - a.timestamp);

        const draftList = document.getElementById('draft-list');
        for (let draft of drafts) {
            let draftButton = document.createElement('button');
            draftButton.innerHTML = `${draft.data.name}&emsp;${new Date(draft.timestamp).toLocaleString()}`;
            draftButton.onclick = () => {
                currentDraft = draft;
                changeProject(draft.data);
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
                    document.getElementById('draft-popover')?.hidePopover();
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
            document.getElementById('draft-popover')?.showPopover();
        }

        drafts.push(currentDraft);
        await writeStoredDrafts(drafts);
        draftStorageErrorReported = false;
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
    writeStoredDrafts(drafts)
        .then(() => { draftStorageErrorReported = false; })
        .catch(reportDraftStorageError);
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
    if (undoStack.length > savedOn && !window.confirm("Wczytanie pliku spowoduje utratę niezapisanych zmian. Kontynuować?")) {
        return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = (event) => {
        const file = event.target.files[0];
        const reader = new FileReader();
        reader.onload = (e) => {
            const data = JSON.parse(e.target.result);
            // Handle the loaded data
            changeProject(data);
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

    removeEditingMarkers();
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
