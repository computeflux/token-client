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
	export class AuthStatus {
	    loggedIn: boolean;
	    accessToken?: string;
	    refreshToken?: string;
	    userInfo?: string;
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
	        this.userInfo = source["userInfo"];
	        this.loginUrl = source["loginUrl"];
	        this.port = source["port"];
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

