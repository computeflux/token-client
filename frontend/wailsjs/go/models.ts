export namespace main {
	
	export class APIKeyInfo {
	    id: number;
	    label: string;
	    maskedKey: string;
	    quotaUsed: number;
	    quotaLimit: number;
	    isPaused: boolean;
	
	    static createFrom(source: any = {}) {
	        return new APIKeyInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.label = source["label"];
	        this.maskedKey = source["maskedKey"];
	        this.quotaUsed = source["quotaUsed"];
	        this.quotaLimit = source["quotaLimit"];
	        this.isPaused = source["isPaused"];
	    }
	}
	export class UserInfo {
	    username: string;
	    address: string;
	    logo: string;
	    walletAddress?: string;
	
	    static createFrom(source: any = {}) {
	        return new UserInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.username = source["username"];
	        this.address = source["address"];
	        this.logo = source["logo"];
	        this.walletAddress = source["walletAddress"];
	    }
	}
	export class AuthStatus {
	    loggedIn: boolean;
	    accessToken?: string;
	    refreshToken?: string;
	    user?: UserInfo;
	    loginUrl?: string;
	    port: number;
	
	    static createFrom(source: any = {}) {
	        return new AuthStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.loggedIn = source["loggedIn"];
	        this.accessToken = source["accessToken"];
	        this.refreshToken = source["refreshToken"];
	        this.user = this.convertValues(source["user"], UserInfo);
	        this.loginUrl = source["loginUrl"];
	        this.port = source["port"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class BackendConfig {
	    url: string;
	    enabled: boolean;
	
	    static createFrom(source: any = {}) {
	        return new BackendConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.url = source["url"];
	        this.enabled = source["enabled"];
	    }
	}
	export class ModelBackendConfig {
	    backends: Record<string, BackendConfig>;
	
	    static createFrom(source: any = {}) {
	        return new ModelBackendConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.backends = this.convertValues(source["backends"], BackendConfig, true);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ModelInfo {
	    id: number;
	    name: string;
	    displayName: string;
	    providerName: string;
	    modelID: string;
	    owner: string;
	    providerID: number;
	    inputModalities: string[];
	    contextLength: number;
	    inPrice: number;
	    cachedPrice: number;
	    outPrice: number;
	    isActive: boolean;
	    createdAt: number;
	    providerType: number;
	    uri: string;
	    apiKeys: string[];
	
	    static createFrom(source: any = {}) {
	        return new ModelInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.displayName = source["displayName"];
	        this.providerName = source["providerName"];
	        this.modelID = source["modelID"];
	        this.owner = source["owner"];
	        this.providerID = source["providerID"];
	        this.inputModalities = source["inputModalities"];
	        this.contextLength = source["contextLength"];
	        this.inPrice = source["inPrice"];
	        this.cachedPrice = source["cachedPrice"];
	        this.outPrice = source["outPrice"];
	        this.isActive = source["isActive"];
	        this.createdAt = source["createdAt"];
	        this.providerType = source["providerType"];
	        this.uri = source["uri"];
	        this.apiKeys = source["apiKeys"];
	    }
	}
	export class OllamaModelInfo {
	    name: string;
	    port: number;
	    containerId: string;
	    isActive: boolean;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new OllamaModelInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.port = source["port"];
	        this.containerId = source["containerId"];
	        this.isActive = source["isActive"];
	        this.error = source["error"];
	    }
	}
	export class RelayStatus {
	    running: boolean;
	    port: number;
	
	    static createFrom(source: any = {}) {
	        return new RelayStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.running = source["running"];
	        this.port = source["port"];
	    }
	}

}

